package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"os"
	"time"

	socks5 "github.com/things-go/go-socks5"
	"golang.getoutline.org/sdk/transport"
)

const maxMessage = 64 * 1024

type request struct {
	Key string `json:"key"`
}

type response struct {
	Port  int    `json:"port,omitempty"`
	Error string `json:"error,omitempty"`
}

// Chrome sends the host name in SOCKS5. The Outline server resolves it.
type remoteDNS struct{}

func (remoteDNS) Resolve(ctx context.Context, _ string) (context.Context, net.IP, error) {
	return ctx, nil, nil
}

func socksServer(dialer transport.StreamDialer) *socks5.Server {
	return socks5.NewServer(
		socks5.WithResolver(remoteDNS{}),
		socks5.WithRule(&socks5.PermitCommand{EnableConnect: true}),
		socks5.WithDial(func(ctx context.Context, _ string, address string) (net.Conn, error) {
			ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
			defer cancel()
			return dialer.DialStream(ctx, address)
		}),
	)
}

func readRequest(input io.Reader) (request, bool) {
	var size uint32
	var message request
	if binary.Read(input, binary.NativeEndian, &size) != nil || size == 0 || size > maxMessage {
		return message, false
	}
	data := make([]byte, size)
	if _, err := io.ReadFull(input, data); err != nil {
		return message, false
	}
	err := json.Unmarshal(data, &message)
	return message, err == nil
}

func writeResponse(output io.Writer, message response) error {
	data, err := json.Marshal(message)
	if err != nil {
		return err
	}
	if err = binary.Write(output, binary.NativeEndian, uint32(len(data))); err != nil {
		return err
	}
	_, err = output.Write(data)
	return err
}

func run(input io.Reader, output io.Writer) {
	message, ok := readRequest(input)
	if !ok {
		return
	}
	dialer, code := outlineDialer(message.Key)
	if code != "" {
		_ = writeResponse(output, response{Error: code})
		return
	}
	listener, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		_ = writeResponse(output, response{Error: "listen"})
		return
	}
	defer listener.Close()
	if writeResponse(output, response{Port: listener.Addr().(*net.TCPAddr).Port}) != nil {
		return
	}
	// Chrome closes stdin when the extension disconnects. Exiting also closes active streams.
	go func() { _, _ = io.Copy(io.Discard, input); _ = listener.Close() }()
	_ = socksServer(dialer).Serve(listener)
}

func main() {
	run(os.Stdin, os.Stdout)
}
