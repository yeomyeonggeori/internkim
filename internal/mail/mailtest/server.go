package mailtest

import (
	"bytes"
	"fmt"
	"net"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapserver"
	"github.com/emersion/go-imap/v2/imapserver/imapmemserver"
)

const sampleLetter = "From: sample@example.com\r\nTo: member1@example.com\r\nSubject: Sample %d\r\nMessage-Id: <sample-%d@example.com>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nA sample letter.\r\n"

type User struct {
	Username  string
	Password  string
	Mailboxes []string
}

type Server struct {
	Address     string
	users       map[string]*imapmemserver.User
	mutex       sync.Mutex
	connections []*trackedConnection
}

type trackedConnection struct {
	net.Conn
	isClosed atomic.Bool
}

func (connection *trackedConnection) Read(buffer []byte) (int, error) {
	read, errorValue := connection.Conn.Read(buffer)
	if errorValue != nil {
		connection.isClosed.Store(true)
	}
	return read, errorValue
}

func (connection *trackedConnection) Close() error {
	connection.isClosed.Store(true)
	return connection.Conn.Close()
}

type trackedListener struct {
	net.Listener
	server *Server
}

func (listener trackedListener) Accept() (net.Conn, error) {
	accepted, errorValue := listener.Listener.Accept()
	if errorValue != nil {
		return nil, errorValue
	}
	connection := &trackedConnection{Conn: accepted}
	listener.server.mutex.Lock()
	listener.server.connections = append(listener.server.connections, connection)
	listener.server.mutex.Unlock()
	return connection, nil
}

type quietLogger struct{}

func (quietLogger) Printf(string, ...any) {}

func Start(t testing.TB, users ...User) *Server {
	t.Helper()
	listener, errorValue := net.Listen("tcp", "127.0.0.1:0")
	if errorValue != nil {
		t.Fatal(errorValue)
	}
	memory := imapmemserver.New()
	server := &Server{Address: listener.Addr().String(), users: map[string]*imapmemserver.User{}}
	for _, user := range users {
		server.users[user.Username] = addUser(t, memory, user)
	}
	imapServer := imapserver.New(&imapserver.Options{
		NewSession: func(*imapserver.Conn) (imapserver.Session, *imapserver.GreetingData, error) {
			return memory.NewSession(), nil, nil
		},
		InsecureAuth: true,
		Caps:         imap.CapSet{imap.CapIMAP4rev1: {}, imap.CapMove: {}},
		Logger:       quietLogger{},
	})
	go func() { _ = imapServer.Serve(trackedListener{Listener: listener, server: server}) }()
	t.Cleanup(func() { _ = imapServer.Close() })
	return server
}

func addUser(t testing.TB, memory *imapmemserver.Server, user User) *imapmemserver.User {
	t.Helper()
	memoryUser := imapmemserver.NewUser(user.Username, user.Password)
	for _, mailbox := range append([]string{"INBOX"}, user.Mailboxes...) {
		if errorValue := memoryUser.Create(mailbox, nil); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
	memory.AddUser(memoryUser)
	return memoryUser
}

func (server *Server) Deliver(t testing.TB, username string, mailbox string, count int) {
	t.Helper()
	for number := 1; number <= count; number++ {
		letter := bytes.NewReader([]byte(fmt.Sprintf(sampleLetter, number, number)))
		if _, errorValue := server.users[username].Append(mailbox, letter, &imap.AppendOptions{}); errorValue != nil {
			t.Fatal(errorValue)
		}
	}
}

func (server *Server) DeliverLetter(t testing.TB, username string, mailbox string, letter string) {
	t.Helper()
	if _, errorValue := server.users[username].Append(mailbox, bytes.NewReader([]byte(letter)), &imap.AppendOptions{}); errorValue != nil {
		t.Fatal(errorValue)
	}
}

func (server *Server) Connections() int {
	server.mutex.Lock()
	defer server.mutex.Unlock()
	return len(server.connections)
}

func (server *Server) OpenConnections() int {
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

func (server *Server) DropConnections() {
	server.mutex.Lock()
	defer server.mutex.Unlock()
	for _, connection := range server.connections {
		_ = connection.Close()
	}
}
