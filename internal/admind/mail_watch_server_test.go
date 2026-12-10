package admind

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
	"github.com/emersion/go-imap/v2/imapserver"
	"github.com/emersion/go-imap/v2/imapserver/imapmemserver"
)

const (
	watchedMailUser     = "member1@example.com"
	watchedMailPassword = "imap-secret"
)

const watchedMailMessage = "From: sample@example.com\r\nTo: member1@example.com\r\nSubject: Sample\r\nMessage-Id: <sample-1@example.com>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nA sample letter.\r\n"

type watchedMailServer struct {
	address     string
	idles       atomic.Int32
	accepted    atomic.Int32
	mutex       sync.Mutex
	connections []*watchedConnection
}

type watchedConnection struct {
	net.Conn
	server   *watchedMailServer
	isClosed atomic.Bool
}

func (connection *watchedConnection) Read(buffer []byte) (int, error) {
	read, errorValue := connection.Conn.Read(buffer)
	connection.server.idles.Add(int32(bytes.Count(buffer[:read], []byte(" IDLE\r\n"))))
	if errorValue != nil {
		connection.isClosed.Store(true)
	}
	return read, errorValue
}

type watchedListener struct {
	net.Listener
	server *watchedMailServer
}

func (listener watchedListener) Accept() (net.Conn, error) {
	accepted, errorValue := listener.Listener.Accept()
	if errorValue != nil {
		return nil, errorValue
	}
	connection := &watchedConnection{Conn: accepted, server: listener.server}
	listener.server.accepted.Add(1)
	listener.server.mutex.Lock()
	listener.server.connections = append(listener.server.connections, connection)
	listener.server.mutex.Unlock()
	return connection, nil
}

func startWatchedMailServer(t *testing.T, mailboxes ...string) *watchedMailServer {
	t.Helper()
	memory := imapmemserver.New()
	user := imapmemserver.NewUser(watchedMailUser, watchedMailPassword)
	for _, mailbox := range append([]string{"INBOX"}, mailboxes...) {
		if errorValue := user.Create(mailbox, nil); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	memory.AddUser(user)
	server := imapserver.New(&imapserver.Options{
		NewSession: func(*imapserver.Conn) (imapserver.Session, *imapserver.GreetingData, error) {
			return memory.NewSession(), nil, nil
		},
		InsecureAuth: true,
		Caps:         imap.CapSet{imap.CapIMAP4rev1: {}},
		Logger:       quietIMAPLogger{},
	})
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	watched := &watchedMailServer{address: listener.Addr().String()}
	go func() { _ = server.Serve(watchedListener{Listener: listener, server: watched}) }()
	t.Cleanup(func() { _ = server.Close() })
	return watched
}

type quietIMAPLogger struct{}

func (quietIMAPLogger) Printf(string, ...any) {}

func (server *watchedMailServer) dropConnections() {
	server.mutex.Lock()
	defer server.mutex.Unlock()
	for _, connection := range server.connections {
		_ = connection.Close()
	}
}

func (server *watchedMailServer) openConnections() int {
	server.mutex.Lock()
	defer server.mutex.Unlock()
	open := 0
	for _, connection := range server.connections {
		if !connection.isClosed.Load() {
			open++
		}
	}
	return open
}

func (server *watchedMailServer) change(t *testing.T, mailbox string, change func(*imapclient.Client) error) {
	t.Helper()
	client, errorValue := imapclient.DialInsecure(server.address, nil)
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	defer client.Close()
	if errorValue := client.Login(watchedMailUser, watchedMailPassword).Wait(); errorValue != nil {
		t.Fatal(errorValue)
	}
	if _, errorValue := client.Select(mailbox, nil).Wait(); errorValue != nil {
		t.Fatal(errorValue)
	}
	if errorValue := change(client); errorValue != nil {
		t.Fatal(errorValue)
	}
	_ = client.Logout().Wait()
}

func (server *watchedMailServer) deliver(t *testing.T, mailbox string, flags ...imap.Flag) {
	t.Helper()
	server.change(t, mailbox, func(client *imapclient.Client) error {
		appending := client.Append(mailbox, int64(len(watchedMailMessage)), &imap.AppendOptions{Flags: flags})
		if _, errorValue := io.WriteString(appending, watchedMailMessage); errorValue != nil {
			return errorValue
		}
		if errorValue := appending.Close(); errorValue != nil {
			return errorValue
		}
		_, errorValue := appending.Wait()
		return errorValue
	})
}

func eventually(t *testing.T, what string, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatalf("waited five seconds for %s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

type mailChangeSignal struct {
	MemberID      string `json:"memberID"`
	Mailbox       string `json:"mailbox"`
	Authorization string `json:"-"`
}

type relayHearingMailChanges struct {
	address string
	signals chan mailChangeSignal
}

func startRelayHearingMailChanges(t *testing.T) *relayHearingMailChanges {
	t.Helper()
	relay := &relayHearingMailChanges{signals: make(chan mailChangeSignal, 16)}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != relayMailChangedPath {
			http.NotFound(writer, request)
			return
		}
		var signal mailChangeSignal
		_ = json.NewDecoder(request.Body).Decode(&signal)
		signal.Authorization = request.Header.Get("Authorization")
		relay.signals <- signal
		writer.WriteHeader(http.StatusNoContent)
	}))
	t.Cleanup(server.Close)
	relay.address = server.URL
	return relay
}

func (relay *relayHearingMailChanges) nextSignal(t *testing.T) mailChangeSignal {
	t.Helper()
	select {
	case signal := <-relay.signals:
		return signal
	case <-time.After(5 * time.Second):
		t.Fatal("the relay heard no mail change within five seconds")
		return mailChangeSignal{}
	}
}

func (relay *relayHearingMailChanges) expectQuiet(t *testing.T, period time.Duration) {
	t.Helper()
	select {
	case signal := <-relay.signals:
		t.Fatalf("the relay heard another mail change: %+v", signal)
	case <-time.After(period):
	}
}

type planeListingMailAccounts struct {
	mutex         sync.Mutex
	accounts      []map[string]any
	notifications chan heardNotification
	notifyDelay   time.Duration
}

type heardNotification struct {
	Emails []string `json:"emails"`
	Tag    string   `json:"tag"`
}

func (plane *planeListingMailAccounts) nextNotification(t *testing.T) heardNotification {
	t.Helper()
	select {
	case heard := <-plane.notifications:
		return heard
	case <-time.After(5 * time.Second):
		t.Fatal("nobody was notified within five seconds")
		return heardNotification{}
	}
}

func (plane *planeListingMailAccounts) expectNoNotification(t *testing.T, period time.Duration) {
	t.Helper()
	select {
	case heard := <-plane.notifications:
		t.Fatalf("somebody was notified again: %+v", heard)
	case <-time.After(period):
	}
}

func (plane *planeListingMailAccounts) hearNotification(writer http.ResponseWriter, request *http.Request) {
	var heard heardNotification
	_ = json.NewDecoder(request.Body).Decode(&heard)
	time.Sleep(plane.notifyDelay)
	plane.notifications <- heard
	_, _ = writer.Write([]byte(`{"told":1,"reached":1}`))
}

func (plane *planeListingMailAccounts) hold(accounts ...map[string]any) {
	plane.mutex.Lock()
	defer plane.mutex.Unlock()
	plane.accounts = accounts
}

func startPlaneListingMailAccounts(t *testing.T, plane *planeListingMailAccounts) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		if request.URL.Path == "/functions/v1/notify" {
			plane.hearNotification(writer, request)
			return
		}
		if request.URL.Path != "/api/agent/mail-accounts" {
			_, _ = writer.Write([]byte(`{}`))
			return
		}
		plane.mutex.Lock()
		document, _ := json.Marshal(map[string]any{"accounts": plane.accounts})
		plane.mutex.Unlock()
		_, _ = writer.Write(document)
	}))
	t.Cleanup(server.Close)
	return server
}

func watchedMailAccountAt(address string, mailbox string) map[string]any {
	host, port, _ := net.SplitHostPort(address)
	portNumber := 0
	for _, digit := range port {
		portNumber = portNumber*10 + int(digit-'0')
	}
	return map[string]any{
		"ActorEmail": watchedMailUser, "Email": watchedMailUser, "FromAddress": watchedMailUser,
		"IMAPHost": host, "IMAPPort": portNumber, "IMAPSecurity": "none",
		"IMAPUsername": watchedMailUser, "IMAPPassword": watchedMailPassword,
		"SMTPHost": host, "SMTPPort": 25, "SMTPSecurity": "none",
		"SMTPUsername": watchedMailUser, "SMTPPassword": "smtp-secret",
		"DefaultMailbox": mailbox, "MemberID": "member-1",
	}
}

type serverWithoutIdle struct {
	address  string
	accepted atomic.Int32
}

func startServerWithoutIdle(t *testing.T) *serverWithoutIdle {
	t.Helper()
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	t.Cleanup(func() { _ = listener.Close() })
	server := &serverWithoutIdle{address: listener.Addr().String()}
	go func() {
		for {
			connection, errorValue := listener.Accept()
			if errorValue != nil {
				return
			}
			server.accepted.Add(1)
			go answerWithoutIdle(connection)
		}
	}()
	return server
}

func answerWithoutIdle(connection net.Conn) {
	defer connection.Close()
	_, _ = io.WriteString(connection, "* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] ready\r\n")
	lines := bufio.NewScanner(connection)
	for lines.Scan() {
		tag, command, _ := strings.Cut(lines.Text(), " ")
		verb, _, _ := strings.Cut(strings.ToUpper(command), " ")
		switch verb {
		case "CAPABILITY":
			_, _ = io.WriteString(connection, "* CAPABILITY IMAP4rev1 AUTH=PLAIN\r\n"+tag+" OK done\r\n")
		case "LOGIN":
			_, _ = io.WriteString(connection, tag+" OK [CAPABILITY IMAP4rev1] logged in\r\n")
		case "LOGOUT":
			_, _ = io.WriteString(connection, "* BYE\r\n"+tag+" OK done\r\n")
			return
		default:
			_, _ = io.WriteString(connection, tag+" OK done\r\n")
		}
	}
}
