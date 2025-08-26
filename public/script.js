class ChatApp {
    constructor() {
        this.socket = null;
        this.username = null;
        this.typingTimer = null;
        this.isTyping = false;
        this.messageQueue = [];
        this.renderTimer = null;
        this.lastScrollTop = 0;
        this.isScrolledToBottom = true;
        this.typingUsers = new Set();
        
        this.initializeElements();
        this.attachEventListeners();
        
        // Performance optimization: Use requestAnimationFrame for DOM updates
        this.boundRenderMessages = this.renderQueuedMessages.bind(this);
    }

    initializeElements() {
        // Login elements
        this.loginScreen = document.getElementById('login-screen');
        this.usernameInput = document.getElementById('username-input');
        this.joinBtn = document.getElementById('join-btn');
        
        // Chat elements
        this.chatScreen = document.getElementById('chat-screen');
        this.messagesContainer = document.getElementById('messages-container');
        this.messageInput = document.getElementById('message-input');
        this.sendBtn = document.getElementById('send-btn');
        this.usersList = document.getElementById('users-list');
        this.userCount = document.getElementById('user-count');
        this.currentUserSpan = document.getElementById('current-user');
        this.leaveBtn = document.getElementById('leave-btn');
        this.typingIndicator = document.getElementById('typing-indicator');
    }

    attachEventListeners() {
        // Login events
        this.joinBtn.addEventListener('click', () => this.joinChat());
        this.usernameInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.joinChat();
        });

        // Chat events
        this.sendBtn.addEventListener('click', () => this.sendMessage());
        this.messageInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.sendMessage();
            } else {
                this.handleTyping();
            }
        });
        
        // Debounced typing handler
        this.messageInput.addEventListener('input', this.debounce(() => this.handleTyping(), 100));
        this.leaveBtn.addEventListener('click', () => this.leaveChat());
        
        // Scroll optimization
        this.messagesContainer.addEventListener('scroll', this.debounce(() => {
            this.checkScrollPosition();
        }, 100));
        
        // Page visibility API for performance
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.messageQueue.length > 0) {
                this.processMessageQueue();
            }
        });
    }

    joinChat() {
        const username = this.usernameInput.value.trim();
        
        if (!username) {
            alert('Please enter a username');
            return;
        }

        if (username.length > 20) {
            alert('Username must be 20 characters or less');
            return;
        }

        this.username = username;
        this.initializeSocket();
    }

    initializeSocket() {
        this.socket = io();

        // Connection events
        this.socket.on('connect', () => {
            console.log('Connected to server');
            this.socket.emit('join', this.username);
        });

        this.socket.on('disconnect', () => {
            console.log('Disconnected from server');
        });

        // User events
        this.socket.on('user-joined', (data) => {
            this.showChatScreen();
            this.updateUsersList(data.users);
            this.updateUserCount(data.userCount);
            
            // Load message history if available
            if (data.messageHistory && data.messageHistory.length > 0) {
                this.loadMessageHistory(data.messageHistory);
            }
            
            if (data.user !== this.username) {
                this.addSystemMessage(`${data.user} joined the chat`);
            }
        });

        this.socket.on('user-left', (data) => {
            this.updateUsersList(data.users);
            this.updateUserCount(data.userCount);
            this.addSystemMessage(`${data.user} left the chat`);
        });

        this.socket.on('users-list', (data) => {
            this.updateUsersList(data.users);
            this.updateUserCount(data.userCount);
        });

        // Message events
        this.socket.on('new-message', (data) => {
            this.queueMessage(data);
        });

        // Typing events
        this.socket.on('user-typing', (data) => {
            this.showTypingIndicator(data.user);
        });

        this.socket.on('user-stop-typing', (data) => {
            this.hideTypingIndicator(data.user);
        });

        // Connection recovery
        this.socket.on('reconnect', () => {
            console.log('Reconnected to server');
            if (this.username) {
                this.socket.emit('join', this.username);
            }
        });

        // Error events
        this.socket.on('error', (error) => {
            alert(error.message);
        });
    }

    showChatScreen() {
        this.loginScreen.classList.add('hidden');
        this.chatScreen.classList.remove('hidden');
        this.currentUserSpan.textContent = this.username;
        this.messageInput.focus();
    }

    sendMessage() {
        const message = this.messageInput.value.trim();
        
        if (!message || !this.socket) return;

        this.socket.emit('send-message', {
            message: message,
            timestamp: new Date().toISOString()
        });

        this.messageInput.value = '';
        this.stopTyping();
    }

    addMessage(data) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${data.user === this.username ? 'own' : 'other'}`;
        
        const timeString = new Date(data.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
        });
        
        messageDiv.innerHTML = `
            <div class="message-info">
                ${data.user} • ${timeString}
            </div>
            <div class="message-content">
                ${this.escapeHtml(data.message)}
            </div>
        `;
        
        this.messagesContainer.appendChild(messageDiv);
        
        // Limit DOM nodes for performance
        this.limitMessageHistory();
        
        if (this.isScrolledToBottom) {
            this.scrollToBottom();
        }
    }
    
    queueMessage(data) {
        this.messageQueue.push(data);
        if (!this.renderTimer) {
            this.renderTimer = requestAnimationFrame(this.boundRenderMessages);
        }
    }
    
    renderQueuedMessages() {
        const fragment = document.createDocumentFragment();
        
        while (this.messageQueue.length > 0) {
            const data = this.messageQueue.shift();
            const messageDiv = this.createMessageElement(data);
            fragment.appendChild(messageDiv);
        }
        
        this.messagesContainer.appendChild(fragment);
        this.limitMessageHistory();
        
        if (this.isScrolledToBottom) {
            this.scrollToBottom();
        }
        
        this.renderTimer = null;
    }
    
    createMessageElement(data) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${data.user === this.username ? 'own' : 'other'}`;
        
        const timeString = new Date(data.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
        });
        
        messageDiv.innerHTML = `
            <div class="message-info">
                ${data.user} • ${timeString}
            </div>
            <div class="message-content">
                ${this.escapeHtml(data.message)}
            </div>
        `;
        
        return messageDiv;
    }
    
    limitMessageHistory() {
        const messages = this.messagesContainer.children;
        const maxMessages = 100;
        
        while (messages.length > maxMessages) {
            this.messagesContainer.removeChild(messages[0]);
        }
    }
    
    loadMessageHistory(messages) {
        const fragment = document.createDocumentFragment();
        
        messages.forEach(data => {
            const messageDiv = this.createMessageElement(data);
            fragment.appendChild(messageDiv);
        });
        
        this.messagesContainer.appendChild(fragment);
        this.scrollToBottom();
    }
    
    processMessageQueue() {
        if (this.messageQueue.length > 0 && !this.renderTimer) {
            this.renderTimer = requestAnimationFrame(this.boundRenderMessages);
        }
    }

    addSystemMessage(message) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'system-message';
        messageDiv.textContent = message;
        
        this.messagesContainer.appendChild(messageDiv);
        this.scrollToBottom();
    }

    updateUsersList(users) {
        this.usersList.innerHTML = '';
        
        users.forEach(user => {
            const userDiv = document.createElement('div');
            userDiv.className = `user-item ${user === this.username ? 'current-user' : ''}`;
            userDiv.innerHTML = `
                <i class="fas fa-user"></i>
                ${this.escapeHtml(user)} ${user === this.username ? '(You)' : ''}
            `;
            this.usersList.appendChild(userDiv);
        });
    }

    updateUserCount(count) {
        this.userCount.textContent = `${count} user${count !== 1 ? 's' : ''} online`;
    }

    handleTyping() {
        if (!this.socket) return;

        if (!this.isTyping) {
            this.isTyping = true;
            this.socket.emit('typing');
        }

        clearTimeout(this.typingTimer);
        this.typingTimer = setTimeout(() => {
            this.stopTyping();
        }, 1000);
    }
    
    checkScrollPosition() {
        const threshold = 100;
        const isAtBottom = this.messagesContainer.scrollHeight - this.messagesContainer.scrollTop - this.messagesContainer.clientHeight < threshold;
        this.isScrolledToBottom = isAtBottom;
    }
    
    debounce(func, delay) {
        let timeoutId;
        return function (...args) {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(() => func.apply(this, args), delay);
        };
    }

    stopTyping() {
        if (this.isTyping && this.socket) {
            this.isTyping = false;
            this.socket.emit('stop-typing');
        }
        clearTimeout(this.typingTimer);
    }

    showTypingIndicator(user) {
        if (user === this.username) return;
        
        this.typingUsers.add(user);
        this.updateTypingIndicator();
    }

    hideTypingIndicator(user) {
        this.typingUsers.delete(user);
        this.updateTypingIndicator();
    }
    
    updateTypingIndicator() {
        const typingArray = Array.from(this.typingUsers);
        
        if (typingArray.length === 0) {
            this.typingIndicator.textContent = '';
        } else if (typingArray.length === 1) {
            this.typingIndicator.textContent = `${typingArray[0]} is typing...`;
        } else if (typingArray.length === 2) {
            this.typingIndicator.textContent = `${typingArray[0]} and ${typingArray[1]} are typing...`;
        } else {
            this.typingIndicator.textContent = `${typingArray.length} users are typing...`;
        }
    }

    leaveChat() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        
        this.username = null;
        this.chatScreen.classList.add('hidden');
        this.loginScreen.classList.remove('hidden');
        this.usernameInput.value = '';
        this.messagesContainer.innerHTML = '';
        this.typingIndicator.innerHTML = '';
        this.usernameInput.focus();
    }

    scrollToBottom() {
        this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

// Initialize the chat app when the DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new ChatApp();
});

// Handle page visibility changes
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        // Page is hidden, user might have switched tabs
    } else {
        // Page is visible again
    }
});
