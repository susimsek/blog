---
title: 'Build a WebSocket Chat Application with Go'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Build a local browser chat with Go and WebSockets, including connection cleanup, bounded queues, and message validation.'
thumbnail: '/images/go-websocket-chat-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

HTTP works well for requests with a defined response, but chat also needs the server to push messages to connected browsers. WebSockets keep a bidirectional connection open after an HTTP upgrade. This tutorial builds a single-room chat that runs locally, without a database or login.

## 🌟 What You Will Build

Each browser sends text to a Go server. A hub broadcasts accepted messages to every connected client, including the sender. Each connection has one reader and one writer; a bounded queue disconnects clients that cannot keep up instead of blocking everyone else. Messages and connected users exist only in memory.

## 📋 Prerequisites

- Go 1.21 or later and a modern browser.
- A terminal with network access to download `github.com/gorilla/websocket`.
- Basic familiarity with Go, HTML, and JavaScript. Port 8080 on `127.0.0.1` must be available.

## 🛠️ Step 1: Create the Project

Create a directory outside this blog repository and initialize the module:

```bash
mkdir go-websocket-chat
cd go-websocket-chat
go mod init example.com/go-websocket-chat
go get github.com/gorilla/websocket@v1.5.3
```

The module path is local to this example; the dependency version is pinned in `go.mod`. Run the remaining commands from this directory.

## 🛠️ Step 2: Add the Go Server

Create `main.go`:

```go
package main

import (
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gorilla/websocket"
)

const (
	maxMessage = 1024
	writeWait  = 10 * time.Second
	pongWait   = 60 * time.Second
	pingPeriod = 50 * time.Second
)

type client struct {
	conn *websocket.Conn
	send chan []byte
}

type hub struct {
	join  chan *client
	leave chan *client
	data  chan []byte
}

func (h *hub) run() {
	clients := make(map[*client]bool)
	remove := func(c *client) {
		if clients[c] {
			delete(clients, c)
			close(c.send)
		}
	}
	for {
		select {
		case c := <-h.join:
			clients[c] = true
		case c := <-h.leave:
			remove(c)
		case message := <-h.data:
			for c := range clients {
				select {
				case c.send <- message:
				default:
					remove(c)
				}
			}
		}
	}
}

func (c *client) write() {
	ticker := time.NewTicker(pingPeriod)
	defer ticker.Stop()
	defer c.conn.Close()
	for {
		select {
		case message, ok := <-c.send:
			if !ok {
				return
			}
			if err := c.conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, message); err != nil {
				return
			}
		case <-ticker.C:
			if err := c.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeWait)); err != nil {
				return
			}
		}
	}
}

func (c *client) read(h *hub) {
	defer func() { h.leave <- c; c.conn.Close() }()
	c.conn.SetReadLimit(maxMessage)
	if err := c.conn.SetReadDeadline(time.Now().Add(pongWait)); err != nil {
		return
	}
	c.conn.SetPongHandler(func(string) error {
		return c.conn.SetReadDeadline(time.Now().Add(pongWait))
	})
	for {
		kind, message, err := c.conn.ReadMessage()
		if err != nil {
			return
		}
		if kind != websocket.TextMessage || !utf8.Valid(message) {
			continue
		}
		text := strings.TrimSpace(string(message))
		if text != "" {
			h.data <- []byte(text)
		}
	}
}

func main() {
	h := &hub{join: make(chan *client), leave: make(chan *client), data: make(chan []byte)}
	go h.run()
	upgrader := websocket.Upgrader{
		CheckOrigin: func(r *http.Request) bool {
			return r.Header.Get("Origin") == "http://127.0.0.1:8080"
		},
	}
	http.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		c := &client{conn: conn, send: make(chan []byte, 16)}
		h.join <- c
		go c.write()
		c.read(h)
	})
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, "index.html")
	})
	log.Println("Open http://127.0.0.1:8080")
	log.Fatal(http.ListenAndServe("127.0.0.1:8080", nil))
}
```

The hub alone owns the client map and closes outbound queues. Its removal operation is idempotent: an overloaded client can be removed before its reader reports disconnection. The writer closes the socket on exit, which also unblocks the reader; the reader then unregisters. Ping/pong deadlines detect inactive connections. The 1,024-byte limit applies to the WebSocket message, not the number of characters.

## 🛠️ Step 3: Add the Browser Client

Create `index.html` in the same directory:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Local chat</title>
  </head>
  <body>
    <h1>Local chat</h1>
    <p id="status">Connecting...</p>
    <ul id="messages"></ul>
    <form id="chat">
      <label for="message">Message</label>
      <input id="message" autocomplete="off" required />
      <button type="submit" disabled>Send</button>
    </form>
    <script>
      const socket = new WebSocket(`ws://${location.host}/ws`);
      const status = document.querySelector('#status');
      const form = document.querySelector('#chat');
      const input = document.querySelector('#message');
      const button = form.querySelector('button');
      const messages = document.querySelector('#messages');

      socket.addEventListener('open', () => {
        status.textContent = 'Connected';
        button.disabled = false;
      });
      socket.addEventListener('message', event => {
        const item = document.createElement('li');
        item.textContent = event.data;
        messages.appendChild(item);
      });
      socket.addEventListener('close', () => {
        status.textContent = 'Disconnected. Reload to reconnect.';
        button.disabled = true;
      });
      socket.addEventListener('error', () => {
        status.textContent = 'Connection error';
      });
      form.addEventListener('submit', event => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text || socket.readyState !== WebSocket.OPEN) return;
        if (new TextEncoder().encode(text).length > 1024) {
          status.textContent = 'Message exceeds 1024 bytes';
          return;
        }
        socket.send(text);
        input.value = '';
        status.textContent = 'Connected';
      });
    </script>
  </body>
</html>
```

`textContent` displays received messages as text rather than interpreting them as HTML. Client-side validation improves feedback; the server still enforces its own limit and validates UTF-8.

## 🧪 Step 4: Run and Verify

```bash
go run .
```

Open `http://127.0.0.1:8080` in two tabs. Both should say `Connected`; a nonempty message sent in either tab should appear in both. Whitespace-only input is ignored, and a message over 1,024 UTF-8 bytes is rejected by the page. Closing a tab removes its connection; stop the process with Ctrl+C and the remaining tab reports disconnection. The exact origin matters: `localhost:8080` is not accepted by this example's origin check.

To clean up, stop the process and remove the example directory when you no longer need it. Stopping the process closes the sockets; this demo does not implement graceful WebSocket shutdown or persist messages.

## 🛠️ Step 5: Understand the Security Boundary

This is a local demonstration, not an authenticated service. The exact origin check rejects missing or different browser origins, but Origin is not authentication and a non-browser client can forge it. Before exposing a service, use HTTPS and `wss://`, authenticate and authorize the handshake, validate allowed origins for the deployed host, limit connections and message rates, and configure the reverse proxy for WebSocket upgrades and timeouts. Add observability, a deliberate shutdown strategy, and persistent or shared messaging if needed; this in-memory hub cannot broadcast between server instances.

The server reads text messages up to the configured limit and discards invalid UTF-8 and binary messages. It does not moderate content, identify senders, provide delivery guarantees, or bound the browser's displayed history. No throughput or scalability claim is implied.

References: [Gorilla WebSocket documentation](https://pkg.go.dev/github.com/gorilla/websocket), [MDN WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket), and [Go net/http](https://pkg.go.dev/net/http).

---

## 🏁 Conclusion

You now have a single-room local chat with a Go hub, one reader and writer per connection, and bounded outbound queues. Add authentication and a shared message layer before treating it as a network service.
