package inbox

import (
	"encoding/json"
	"sync"
)

type Event struct {
	Type           string `json:"type"`
	ConversationID string `json:"conversation_id,omitempty"`
	Payload        any    `json:"payload"`
}

type Hub struct {
	mu       sync.RWMutex
	byBot    map[string]map[chan []byte]struct{}
	byConv   map[string]map[chan []byte]struct{}
}

func NewHub() *Hub {
	return &Hub{
		byBot:  make(map[string]map[chan []byte]struct{}),
		byConv: make(map[string]map[chan []byte]struct{}),
	}
}

func (h *Hub) SubscribeBot(botID string) (chan []byte, func()) {
	ch := make(chan []byte, 32)
	h.mu.Lock()
	if h.byBot[botID] == nil {
		h.byBot[botID] = make(map[chan []byte]struct{})
	}
	h.byBot[botID][ch] = struct{}{}
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		delete(h.byBot[botID], ch)
		close(ch)
		h.mu.Unlock()
	}
}

func (h *Hub) SubscribeConv(convID string) (chan []byte, func()) {
	ch := make(chan []byte, 32)
	h.mu.Lock()
	if h.byConv[convID] == nil {
		h.byConv[convID] = make(map[chan []byte]struct{})
	}
	h.byConv[convID][ch] = struct{}{}
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		delete(h.byConv[convID], ch)
		close(ch)
		h.mu.Unlock()
	}
}

func (h *Hub) Publish(botID, convID string, ev Event) {
	b, err := json.Marshal(ev)
	if err != nil {
		return
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.byBot[botID] {
		select {
		case ch <- b:
		default:
		}
	}
	if convID != "" {
		for ch := range h.byConv[convID] {
			select {
			case ch <- b:
			default:
			}
		}
	}
}
