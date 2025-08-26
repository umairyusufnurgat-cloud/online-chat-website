const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const compression = require('compression');
const { PerformanceMonitor, ConnectionHealthChecker, MemoryCleanup } = require('./performance-monitor');

const app = express();
const server = http.createServer(app);

// Configure Socket.IO with performance optimizations
const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
    pingInterval: 25000,
    compression: true,
    perMessageDeflate: true
});

// Store connected users and message history
const users = new Map();
const userSockets = new Map();
const messageHistory = [];
const MAX_MESSAGE_HISTORY = 100;
const userTypingStatus = new Map();

// Rate limiting
const rateLimits = new Map();
const RATE_LIMIT_WINDOW = 1000; // 1 second
const RATE_LIMIT_MAX_MESSAGES = 5;

// Initialize performance monitoring
const performanceMonitor = new PerformanceMonitor();
let connectionHealthChecker;
let memoryCleanup;

// Enable compression
app.use(compression());

// Serve static files from public directory with caching
app.use(express.static(path.join(__dirname, 'public'), {
    maxAge: '1d', // Cache for 1 day
    etag: true,
    lastModified: true
}));

// Routes
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Socket.IO connection handling
io.on('connection', (socket) => {
    const connectTime = Date.now();
    performanceMonitor.trackConnection('connect');
    console.log(`User connected: ${socket.id}`);
    
    // Track connection performance
    performanceMonitor.trackResponseTime(connectTime);
    
    // Handle user joining
    socket.on('join', (username) => {
        // Check if username is already taken
        if (users.has(username)) {
            socket.emit('error', { message: 'Username already taken. Please choose another one.' });
            return;
        }
        
        // Validate username
        if (!username || username.trim() === '' || username.length > 20) {
            socket.emit('error', { message: 'Invalid username. Must be 1-20 characters.' });
            return;
        }
        
        const cleanUsername = username.trim();
        
        // Store user info
        users.set(cleanUsername, {
            id: socket.id,
            username: cleanUsername,
            joinTime: new Date()
        });
        userSockets.set(socket.id, cleanUsername);
        
        // Join user to the main room
        socket.join('main');
        
        // Send confirmation to user with message history
        socket.emit('user-joined', {
            user: cleanUsername,
            users: Array.from(users.keys()),
            userCount: users.size,
            messageHistory: messageHistory.slice(-50) // Last 50 messages
        });
        
        // Broadcast to other users
        socket.to('main').emit('user-joined', {
            user: cleanUsername,
            users: Array.from(users.keys()),
            userCount: users.size
        });
        
        console.log(`${cleanUsername} joined the chat`);
    });
    
    // Handle sending messages with rate limiting
    socket.on('send-message', (data) => {
        const username = userSockets.get(socket.id);
        
        if (!username) {
            socket.emit('error', { message: 'You must join the chat first.' });
            return;
        }
        
        // Rate limiting
        const now = Date.now();
        const userLimit = rateLimits.get(socket.id) || { count: 0, resetTime: now + RATE_LIMIT_WINDOW };
        
        if (now > userLimit.resetTime) {
            userLimit.count = 0;
            userLimit.resetTime = now + RATE_LIMIT_WINDOW;
        }
        
        if (userLimit.count >= RATE_LIMIT_MAX_MESSAGES) {
            socket.emit('error', { message: 'Rate limit exceeded. Please slow down.' });
            return;
        }
        
        userLimit.count++;
        rateLimits.set(socket.id, userLimit);
        
        if (!data.message || data.message.trim() === '') {
            return;
        }
        
        const message = data.message.trim();
        
        // Validate message length
        if (message.length > 500) {
            socket.emit('error', { message: 'Message too long. Maximum 500 characters.' });
            return;
        }
        
        const messageData = {
            user: username,
            message: message,
            timestamp: new Date().toISOString(),
            id: Date.now() + Math.random()
        };
        
        // Store in message history
        messageHistory.push(messageData);
        if (messageHistory.length > MAX_MESSAGE_HISTORY) {
            messageHistory.shift();
        }
        
        // Track message performance
        performanceMonitor.trackMessage();
        
        // Broadcast message to all users in the main room
        io.to('main').emit('new-message', messageData);
        
        console.log(`Message from ${username}: ${message}`);
        
        // Track response time
        performanceMonitor.trackResponseTime(now);
    });
    
    // Handle typing indicators with debouncing
    socket.on('typing', () => {
        const username = userSockets.get(socket.id);
        if (username) {
            // Clear existing typing timeout
            const existingTimeout = userTypingStatus.get(socket.id);
            if (existingTimeout) {
                clearTimeout(existingTimeout);
            }
            
            socket.to('main').emit('user-typing', { user: username });
            
            // Auto-stop typing after 3 seconds
            const timeout = setTimeout(() => {
                socket.to('main').emit('user-stop-typing', { user: username });
                userTypingStatus.delete(socket.id);
            }, 3000);
            
            userTypingStatus.set(socket.id, timeout);
        }
    });
    
    socket.on('stop-typing', () => {
        const username = userSockets.get(socket.id);
        if (username) {
            const existingTimeout = userTypingStatus.get(socket.id);
            if (existingTimeout) {
                clearTimeout(existingTimeout);
                userTypingStatus.delete(socket.id);
            }
            socket.to('main').emit('user-stop-typing', { user: username });
        }
    });
    
    // Handle user disconnection
    socket.on('disconnect', () => {
        const username = userSockets.get(socket.id);
        
        if (username) {
            // Cleanup user data
            users.delete(username);
            userSockets.delete(socket.id);
            rateLimits.delete(socket.id);
            const typingTimeout = userTypingStatus.get(socket.id);
            if (typingTimeout) {
                clearTimeout(typingTimeout);
                userTypingStatus.delete(socket.id);
            }
            
            // Broadcast to remaining users
            socket.to('main').emit('user-left', {
                user: username,
                users: Array.from(users.keys()),
                userCount: users.size
            });
            
            console.log(`${username} left the chat`);
        } else {
            console.log(`User disconnected: ${socket.id}`);
        }
        
        // Track disconnection
        performanceMonitor.trackConnection('disconnect');
    });
    
    // Handle manual leave
    socket.on('leave', () => {
        socket.disconnect();
    });
});

// Enhanced error handling
process.on('uncaughtException', (err) => {
    performanceMonitor.trackError(err);
    console.error('Uncaught Exception:', err);
    // Don't exit immediately, log and continue
});

process.on('unhandledRejection', (reason, promise) => {
    const error = { message: `Unhandled Rejection: ${reason}` };
    performanceMonitor.trackError(error);
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Handle Socket.IO errors
io.on('error', (error) => {
    performanceMonitor.trackError(error);
    console.error('Socket.IO Error:', error);
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`\n🚀 Chat server is running!`);
    console.log(`📡 Server: http://localhost:${PORT}`);
    console.log(`👥 Users online: ${users.size}`);
    console.log(`⚡ Socket.IO enabled for real-time chat\n`);
    
    // Initialize monitoring services
    connectionHealthChecker = new ConnectionHealthChecker(io);
    memoryCleanup = new MemoryCleanup(users, userSockets, rateLimits, messageHistory);
    
    // Start monitoring
    performanceMonitor.startMonitoring(60000); // Every minute
    connectionHealthChecker.startHealthCheck(30000); // Every 30 seconds
    memoryCleanup.startCleanup(300000); // Every 5 minutes
    
    console.log('✅ Performance monitoring enabled');
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\n⏹️  Shutting down server...');
    server.close(() => {
        console.log('✅ Server closed');
        process.exit(0);
    });
});

// Export for testing
module.exports = { app, server, io };
