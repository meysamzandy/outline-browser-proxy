package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.getoutline.org/sdk/transport"
	"golang.getoutline.org/sdk/transport/shadowsocks"
	"golang.getoutline.org/sdk/x/configurl"
	"golang.getoutline.org/sdk/x/websocket"
	"gopkg.in/yaml.v3"
)

var invalid = errors.New("unsupported Outline configuration")
var registry = configurl.NewDefaultRegistry()

func outlineDialer(key string) (transport.StreamDialer, string) {
	key = strings.TrimSpace(key)
	if len(key) == 0 || len(key) > 16384 {
		return nil, "key"
	}
	link, err := url.Parse(key)
	if err != nil || link.Hostname() == "" {
		return nil, "key"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	var dialer transport.StreamDialer
	switch link.Scheme {
	case "ss":
		dialer, err = staticDialer(ctx, link)
	case "ssconf", "https":
		link.Scheme, link.Fragment = "https", ""
		data, downloadErr := fetchConfig(ctx, link)
		if downloadErr != nil {
			return nil, "download"
		}
		dialer, err = dynamicDialer(ctx, data)
	default:
		return nil, "key"
	}
	if err != nil || dialer == nil {
		return nil, "key"
	}
	return dialer, ""
}

func staticDialer(ctx context.Context, link *url.URL) (transport.StreamDialer, error) {
	if link.Scheme != "ss" || link.Host == "" || link.Opaque != "" || link.Query().Has("plugin") {
		return nil, invalid
	}
	if link.User != nil && !validAddress(link.Host) {
		return nil, invalid
	}
	// A URL fragment is a display label. Encoding reserved separators keeps it out
	// of the SDK's transport stack syntax.
	plain := *link
	plain.Fragment, plain.RawFragment = "", ""
	return configurl.New[transport.StreamDialer](ctx, registry, strings.ReplaceAll(plain.String(), "|", "%7C"))
}

func fetchConfig(ctx context.Context, location *url.URL) ([]byte, error) {
	const limit = 128 * 1024
	if location.User != nil {
		return nil, invalid
	}
	client := &http.Client{
		Transport: &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 || req.URL.Scheme != "https" || req.URL.User != nil {
				return invalid
			}
			return nil
		},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, location.String(), nil)
	if err != nil {
		return nil, err
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, invalid
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(data) > limit {
		return nil, invalid
	}
	return data, nil
}

type shadowsocksConfig struct {
	Type     string    `yaml:"$type"`
	Endpoint yaml.Node `yaml:"endpoint"`
	Cipher   string    `yaml:"cipher"`
	Secret   string    `yaml:"secret"`
	Prefix   string    `yaml:"prefix"`
}

func dynamicDialer(ctx context.Context, data []byte) (transport.StreamDialer, error) {
	text := strings.TrimSpace(strings.TrimPrefix(string(data), "\ufeff"))
	if strings.HasPrefix(text, "ss://") {
		link, err := url.Parse(text)
		if err != nil {
			return nil, err
		}
		return staticDialer(ctx, link)
	}
	var config struct {
		Server    string    `yaml:"server"`
		Port      int       `yaml:"server_port"`
		Password  string    `yaml:"password"`
		Method    string    `yaml:"method"`
		Prefix    string    `yaml:"prefix"`
		Error     yaml.Node `yaml:"error"`
		Transport *struct {
			Type string            `yaml:"$type"`
			TCP  shadowsocksConfig `yaml:"tcp"`
		} `yaml:"transport"`
	}
	if err := yaml.Unmarshal(data, &config); err != nil || config.Error.Kind != 0 {
		return nil, invalid
	}
	if config.Transport != nil {
		tcp := config.Transport.TCP
		if config.Transport.Type != "tcpudp" || tcp.Type != "shadowsocks" {
			return nil, invalid
		}
		endpoint, err := parseEndpoint(tcp.Endpoint, 0)
		if err != nil {
			return nil, err
		}
		return newShadowsocks(endpoint, tcp.Cipher, tcp.Secret, tcp.Prefix)
	}
	address := net.JoinHostPort(strings.Trim(config.Server, "[]"), strconv.Itoa(config.Port))
	if !validAddress(address) {
		return nil, invalid
	}
	endpoint := &transport.TCPEndpoint{Address: address}
	return newShadowsocks(endpoint, config.Method, config.Password, config.Prefix)
}

func validAddress(address string) bool {
	host, port, err := net.SplitHostPort(address)
	number, numberErr := strconv.Atoi(port)
	return err == nil && host != "" && !strings.ContainsAny(host, " \r\n\t/@") && numberErr == nil && number > 0 && number <= 65535
}

func parseEndpoint(node yaml.Node, depth int) (transport.StreamEndpoint, error) {
	if depth >= 8 {
		return nil, invalid
	}
	if node.Kind == yaml.AliasNode && node.Alias != nil {
		return parseEndpoint(*node.Alias, depth+1)
	}
	if node.Kind == yaml.ScalarNode && node.Tag == "!!str" && validAddress(node.Value) {
		return &transport.TCPEndpoint{Address: node.Value}, nil
	}
	var config struct {
		Type     string      `yaml:"$type"`
		URL      string      `yaml:"url"`
		Endpoint yaml.Node   `yaml:"endpoint"`
		Options  []yaml.Node `yaml:"options"`
	}
	if node.Decode(&config) != nil {
		return nil, invalid
	}
	switch config.Type {
	case "first-supported":
		for _, option := range config.Options {
			endpoint, err := parseEndpoint(option, depth+1)
			if err == nil {
				return endpoint, nil
			}
		}
	case "websocket":
		link, err := url.Parse(config.URL)
		if err != nil || (link.Scheme != "wss" && link.Scheme != "ws") || link.Hostname() == "" || link.User != nil {
			return nil, invalid
		}
		port := link.Port()
		if port == "" {
			port = "443"
			if link.Scheme == "ws" {
				port = "80"
			}
		}
		var base transport.StreamEndpoint = &transport.TCPEndpoint{Address: net.JoinHostPort(link.Hostname(), port)}
		if config.Endpoint.Kind != 0 {
			base, err = parseEndpoint(config.Endpoint, depth+1)
			if err != nil {
				return nil, err
			}
		}
		connect, err := websocket.NewStreamEndpoint(link.String(), base)
		return transport.FuncStreamEndpoint(connect), err
	}
	return nil, invalid
}

func newShadowsocks(endpoint transport.StreamEndpoint, cipher, secret, prefix string) (transport.StreamDialer, error) {
	if secret == "" {
		return nil, invalid
	}
	key, err := shadowsocks.NewEncryptionKey(cipher, secret)
	if err != nil {
		return nil, err
	}
	dialer, err := shadowsocks.NewStreamDialer(endpoint, key)
	if err != nil {
		return nil, err
	}
	if prefix != "" {
		dialer.SaltGenerator = shadowsocks.NewPrefixSaltGenerator([]byte(prefix))
	}
	return dialer, nil
}
