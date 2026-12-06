---
title: 'Go ile WebSocket Tabanlı Sohbet Uygulaması Geliştirme'
publishedDate: '2026-11-21'
category:
  id: programming
  name: Programlama
summary: 'Go ve WebSocket ile bağlantı temizliği, sınırlı kuyruklar ve mesaj doğrulaması içeren yerel bir tarayıcı sohbeti geliştirin.'
thumbnail: '/images/go-websocket-chat-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

HTTP, yanıtı belirli istekler için uygundur; sohbette ise sunucunun bağlı tarayıcılara mesaj göndermesi de gerekir. WebSocket, HTTP yükseltmesinden sonra çift yönlü bir bağlantıyı açık tutar. Bu yazıda veritabanı veya giriş gerektirmeyen, yerel olarak çalışan tek odalı bir sohbet geliştireceğiz.

## 🌟 Ne Geliştireceğiz?

Her tarayıcı bir Go sunucusuna metin gönderir. Bir merkez, kabul edilen mesajları gönderen dahil tüm bağlı istemcilere dağıtır. Her bağlantının bir okuyucusu ve bir yazıcısı vardır; sınırlı kuyruk, yavaş istemcileri diğerlerini engellemek yerine bağlantıdan çıkarır. Mesajlar ve bağlı kullanıcılar yalnızca bellekte tutulur.

## 📋 Gereksinimler

- Go 1.21 veya üzeri ve güncel bir tarayıcı.
- `github.com/gorilla/websocket` bağımlılığını indirebilmek için ağ erişimi olan bir terminal.
- Temel Go, HTML ve JavaScript bilgisi. `127.0.0.1` üzerindeki 8080 numaralı port kullanılabilir olmalıdır.

## 🛠️ Adım 1: Projeyi Oluşturun

Bu blog deposunun dışında bir dizin oluşturup modülü başlatın:

```bash
mkdir go-websocket-chat
cd go-websocket-chat
go mod init example.com/go-websocket-chat
go get github.com/gorilla/websocket@v1.5.3
```

Modül yolu bu örneğe özeldir; bağımlılığın sürümü `go.mod` içinde sabitlenir. Kalan komutları bu dizinden çalıştırın.

## 🛠️ Adım 2: Go Sunucusunu Ekleyin

`main.go` dosyasını oluşturun:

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

İstemci haritasının sahibi ve çıkış kuyruklarını kapatan tek bileşen merkezdir. Kaldırma işlemi tekrarlandığında güvenlidir: yavaş bir istemci, okuyucusu bağlantı kesilmesini bildirmeden önce çıkarılmış olabilir. Yazıcı çıkarken soketi kapatır ve okuyucunun beklemesini de sonlandırır; okuyucu ardından kaydı siler. Ping/pong zaman aşımı etkin olmayan bağlantıları tespit eder. 1.024 bayt sınırı karakter sayısına değil WebSocket mesajına uygulanır.

## 🛠️ Adım 3: Tarayıcı İstemcisini Ekleyin

Aynı dizinde `index.html` dosyasını oluşturun:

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

`textContent`, gelen mesajları HTML olarak yorumlamak yerine metin olarak gösterir. İstemci tarafındaki doğrulama geri bildirim sağlar; sunucu da kendi sınırını uygular ve UTF-8 geçerliliğini kontrol eder.

## 🧪 Adım 4: Çalıştırın ve Doğrulayın

```bash
go run .
```

`http://127.0.0.1:8080` adresini iki sekmede açın. İkisinde de `Connected` görünmeli; herhangi birinden gönderilen boş olmayan mesaj iki sekmede de belirmelidir. Yalnızca boşluktan oluşan girdi yok sayılır, 1.024 UTF-8 baytını aşan mesaj sayfa tarafından reddedilir. Bir sekmeyi kapatmak bağlantısını kaldırır; işlemi Ctrl+C ile durdurduğunuzda diğer sekme bağlantının kesildiğini bildirir. Origin değeri tam olarak eşleşmelidir: bu örneğin kontrolü `localhost:8080` adresini kabul etmez.

Temizlik için işlemi durdurun ve artık ihtiyacınız kalmadığında örnek dizinini silin. İşlem durduğunda soketler kapanır; bu örnek WebSocket bağlantılarını kontrollü kapatma veya mesajları kalıcı saklama işlevi sunmaz.

## 🛠️ Adım 5: Güvenlik Sınırını Anlayın

Bu, kimlik doğrulaması olmayan yerel bir örnektir. Tam eşleşmeli origin kontrolü eksik veya farklı tarayıcı origin değerlerini reddeder; ancak Origin kimlik doğrulaması değildir ve tarayıcı dışındaki istemciler tarafından taklit edilebilir. Bir servisi dış erişime açmadan önce HTTPS ve `wss://` kullanın, bağlantı yükseltmesinde kimlik doğrulaması ve yetkilendirme uygulayın, dağıtılan sunucu için izin verilen origin değerlerini doğrulayın, bağlantı ve mesaj hızlarını sınırlayın ve ters vekili WebSocket yükseltmeleri ve zaman aşımları için yapılandırın. Gereksinime göre gözlemlenebilirlik, kontrollü kapatma ve kalıcı veya paylaşılan mesajlaşma ekleyin; bellekteki bu merkez farklı sunucu örnekleri arasında yayın yapamaz.

Sunucu yapılandırılan sınıra kadar metin mesajlarını okur; geçersiz UTF-8 ve ikili mesajları yok sayar. İçerik denetimi, gönderen kimliği veya teslim garantisi sağlamaz ve tarayıcıda gösterilen geçmişi sınırlamaz. Herhangi bir verim veya ölçeklenebilirlik iddiasında bulunulmamaktadır.

Kaynaklar: [Gorilla WebSocket belgeleri](https://pkg.go.dev/github.com/gorilla/websocket), [MDN WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket) ve [Go net/http](https://pkg.go.dev/net/http).

---

## 🏁 Sonuç

Go tabanlı bir merkez, bağlantı başına bir okuyucu ve yazıcı ve sınırlı çıkış kuyruklarıyla tek odalı yerel bir sohbet geliştirdiniz. Uygulamayı ağ servisi olarak kullanmadan önce kimlik doğrulaması ve paylaşılan mesajlaşma katmanı ekleyin.
