package mail

import (
	"bytes"
	"mime"
	"time"

	"github.com/emersion/go-message"
	messagemail "github.com/emersion/go-message/mail"
)

type composedMessage struct {
	document   []byte
	recipients []string
	messageID  string
}

type messageAddresses struct {
	from    *messagemail.Address
	to      []*messagemail.Address
	cc      []*messagemail.Address
	bcc     []*messagemail.Address
	replyTo []*messagemail.Address
}

func createMessageDocument(account Account, input MessageSendRequest) (composedMessage, error) {
	addresses, errorValue := addressesOf(account, input)
	if errorValue != nil {
		return composedMessage{}, errorValue
	}
	header, errorValue := messageHeader(addresses, input)
	if errorValue != nil {
		return composedMessage{}, errorValue
	}
	body, errorValue := messageBody(input)
	if errorValue != nil {
		return composedMessage{}, errorValue
	}
	messageID, errorValue := header.MessageID()
	if errorValue != nil {
		return composedMessage{}, errorValue
	}
	document, errorValue := writeMessage(header, body)
	if errorValue != nil {
		return composedMessage{}, errorValue
	}
	return composedMessage{document: document, recipients: addresses.recipients(), messageID: messageID}, nil
}

func addressesOf(account Account, input MessageSendRequest) (messageAddresses, error) {
	from, errorValue := senderOf(account, input.FromName)
	if errorValue != nil {
		return messageAddresses{}, errorValue
	}
	lists := [][]string{input.To, input.CC, input.BCC, input.ReplyTo}
	parsedLists := make([][]*messagemail.Address, len(lists))
	for index, list := range lists {
		parsedLists[index], errorValue = parseAddresses(list)
		if errorValue != nil {
			return messageAddresses{}, errorValue
		}
	}
	return messageAddresses{from: from, to: parsedLists[0], cc: parsedLists[1], bcc: parsedLists[2], replyTo: parsedLists[3]}, nil
}

func senderOf(account Account, fromName string) (*messagemail.Address, error) {
	from, errorValue := messagemail.ParseAddress(account.FromAddress)
	if errorValue != nil {
		return nil, errorValue
	}
	from.Name = firstNonEmpty(fromName, account.DisplayName, from.Name)
	return from, nil
}

func (addresses messageAddresses) recipients() []string {
	recipients := addressStrings(addresses.to)
	recipients = append(recipients, addressStrings(addresses.cc)...)
	return append(recipients, addressStrings(addresses.bcc)...)
}

func messageHeader(addresses messageAddresses, input MessageSendRequest) (messagemail.Header, error) {
	customFields, errorValue := customHeaderFields(input.Headers)
	if errorValue != nil {
		return messagemail.Header{}, errorValue
	}
	var header messagemail.Header
	header.SetAddressList("From", []*messagemail.Address{addresses.from})
	header.SetAddressList("To", addresses.to)
	header.SetAddressList("Cc", addresses.cc)
	header.SetAddressList("Reply-To", addresses.replyTo)
	header.SetSubject(input.Subject)
	header.SetDate(time.Now())
	for _, field := range customFields {
		header.Add(field.name, mime.QEncoding.Encode("utf-8", field.value))
	}
	return header, header.GenerateMessageID()
}

func writeMessage(header messagemail.Header, body mimePart) ([]byte, error) {
	rootHeader := header.Copy()
	for fields := body.header.Fields(); fields.Next(); {
		rootHeader.Set(fields.Key(), fields.Value())
	}
	var document bytes.Buffer
	writer, errorValue := message.CreateWriter(&document, rootHeader.Header)
	if errorValue != nil {
		return nil, errorValue
	}
	if errorValue := writeContent(writer, body); errorValue != nil {
		return nil, errorValue
	}
	return document.Bytes(), nil
}

func writeContent(writer *message.Writer, part mimePart) error {
	for _, child := range part.children {
		childWriter, errorValue := writer.CreatePart(child.header)
		if errorValue != nil {
			return errorValue
		}
		if errorValue := writeContent(childWriter, child); errorValue != nil {
			return errorValue
		}
	}
	if len(part.children) == 0 {
		if _, errorValue := writer.Write(part.content); errorValue != nil {
			_ = writer.Close()
			return errorValue
		}
	}
	return writer.Close()
}

func parseAddresses(values []string) ([]*messagemail.Address, error) {
	addresses := make([]*messagemail.Address, 0, len(values))
	for _, value := range values {
		address, errorValue := messagemail.ParseAddress(value)
		if errorValue != nil {
			return nil, errorValue
		}
		addresses = append(addresses, address)
	}
	return addresses, nil
}

func addressStrings(addresses []*messagemail.Address) []string {
	values := make([]string, 0, len(addresses))
	for _, address := range addresses {
		values = append(values, address.String())
	}
	return values
}
