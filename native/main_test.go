package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/url"
	"testing"
	"time"

	"golang.getoutline.org/sdk/transport/shadowsocks"
	"golang.org/x/net/proxy"
)

func TestOutlineOverSOCKS(t *testing.T) {
	const cipher = "chacha20-ietf-poly1305"
	const secret = "test-password"
	const target = "outline-test.invalid:80"
	const payload = "hello through Outline"
	server, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	cryptoKey, err := shadowsocks.NewEncryptionKey(cipher, secret)
	if err != nil {
		t.Fatal(err)
	}
	serverResult := make(chan error, 1)
	go func() {
		conn, err := server.Accept()
		if err != nil {
			serverResult <- err
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		reader := shadowsocks.NewReader(conn, cryptoKey)
		// RFC 1928 domain address type, length, host and network-order port.
		want := append([]byte{3, byte(len("outline-test.invalid"))}, []byte("outline-test.invalid")...)
		want = append(want, 0, 80)
		got := make([]byte, len(want)+len(payload))
		if _, err := io.ReadFull(reader, got); err != nil {
			serverResult <- err
			return
		}
		if !bytes.Equal(got, append(want, []byte(payload)...)) {
			serverResult <- fmt.Errorf("unexpected target or payload: %q", got)
			return
		}
		_, err = shadowsocks.NewWriter(conn, cryptoKey).Write([]byte("ok"))
		serverResult <- err
	}()

	in, toHost := io.Pipe()
	fromHost, out := io.Pipe()
	defer toHost.Close()
	defer fromHost.Close()
	done := make(chan struct{})
	go func() {
		defer close(done)
		defer out.Close()
		run(in, out)
	}()
	key := "ss://" + base64.RawURLEncoding.EncodeToString([]byte(cipher+":"+secret)) + "@" + server.Addr().String() + "/?outline=1"
	data, _ := json.Marshal(request{Key: key})
	if err := binary.Write(toHost, binary.NativeEndian, uint32(len(data))); err != nil {
		t.Fatal(err)
	}
	if _, err := toHost.Write(data); err != nil {
		t.Fatal(err)
	}
	wire := bufio.NewReader(fromHost)
	var size uint32
	if err := binary.Read(wire, binary.NativeEndian, &size); err != nil {
		t.Fatal(err)
	}
	if size == 0 || size > maxMessage {
		t.Fatalf("bad response frame: %d", size)
	}
	body := make([]byte, size)
	if _, err := io.ReadFull(wire, body); err != nil {
		t.Fatal(err)
	}
	var reply response
	if err := json.Unmarshal(body, &reply); err != nil || reply.Port <= 0 {
		t.Fatalf("response %s, error %v", body, err)
	}
	dialer, err := proxy.SOCKS5("tcp", fmt.Sprintf("127.0.0.1:%d", reply.Port), nil, &net.Dialer{Timeout: 3 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	conn, err := dialer.Dial("tcp", target)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	if _, err := io.WriteString(conn, payload); err != nil {
		t.Fatal(err)
	}
	received := make([]byte, 2)
	if _, err := io.ReadFull(conn, received); err != nil || string(received) != "ok" {
		t.Fatalf("reply %q, error %v", received, err)
	}
	if err := <-serverResult; err != nil {
		t.Fatal(err)
	}
	_ = toHost.Close()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("native host kept listening after Chrome closed the pipe")
	}
}

func TestAccessKeyFormats(t *testing.T) {
	const raw = "ss://chacha20-ietf-poly1305:password@example.com:443/?prefix=POST%20"
	ctx := context.Background()
	cases := []string{
		raw,
		`{"server":"example.com","server_port":443,"password":"password","method":"chacha20-ietf-poly1305"}`,
		"transport:\n  $type: tcpudp\n  tcp:\n    $type: shadowsocks\n    endpoint: example.com:443\n    cipher: chacha20-ietf-poly1305\n    secret: password\n",
		"transport:\n  $type: tcpudp\n  tcp:\n    $type: shadowsocks\n    endpoint:\n      $type: websocket\n      url: wss://example.com/outline/tcp\n    cipher: chacha20-ietf-poly1305\n    secret: password\n",
	}
	for index, config := range cases {
		if _, err := dynamicDialer(ctx, []byte(config)); err != nil {
			t.Errorf("format %d: %v", index, err)
		}
	}
	plain := "chacha20-ietf-poly1305:password@example.com:443"
	legacy, _ := url.Parse("ss://" + base64.RawURLEncoding.EncodeToString([]byte(plain)))
	if _, err := staticDialer(ctx, legacy); err != nil {
		t.Errorf("legacy key: %v", err)
	}
	for _, bad := range []string{"ss://", "file:///etc/hosts", "ss://chacha20-ietf-poly1305:password@example.com:443/?plugin=example", "ss://p:a@example.com:443"} {
		if _, code := outlineDialer(bad); code != "key" {
			t.Errorf("accepted invalid key")
		}
	}
}
