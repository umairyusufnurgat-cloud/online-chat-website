// Performance monitoring and optimization utilities

class PerformanceMonitor {
    constructor() {
        this.metrics = {
            connections: 0,
            messages: 0,
            errors: 0,
            memoryUsage: 0,
            cpuUsage: 0,
            responseTime: []
        };
        this.startTime = Date.now();
    }

    // Track connection metrics
    trackConnection(action) {
        if (action === 'connect') {
            this.metrics.connections++;
        } else if (action === 'disconnect') {
            this.metrics.connections--;
        }
    }

    // Track message metrics
    trackMessage() {
        this.metrics.messages++;
    }

    // Track errors
    trackError(error) {
        this.metrics.errors++;
        console.error(`[Performance Monitor] Error: ${error.message}`);
    }

    // Track response time
    trackResponseTime(startTime) {
        const responseTime = Date.now() - startTime;
        this.metrics.responseTime.push(responseTime);
        
        // Keep only last 100 measurements
        if (this.metrics.responseTime.length > 100) {
            this.metrics.responseTime.shift();
        }
    }

    // Get performance metrics
    getMetrics() {
        const uptime = Date.now() - this.startTime;
        const avgResponseTime = this.metrics.responseTime.length > 0
            ? this.metrics.responseTime.reduce((a, b) => a + b, 0) / this.metrics.responseTime.length
            : 0;

        return {
            uptime: Math.floor(uptime / 1000), // in seconds
            connections: this.metrics.connections,
            totalMessages: this.metrics.messages,
            totalErrors: this.metrics.errors,
            averageResponseTime: Math.round(avgResponseTime * 100) / 100, // ms
            memoryUsage: process.memoryUsage(),
            cpuUsage: process.cpuUsage()
        };
    }

    // Start periodic monitoring
    startMonitoring(interval = 60000) { // Default: 1 minute
        setInterval(() => {
            const metrics = this.getMetrics();
            console.log('[Performance Monitor] Current metrics:', {
                uptime: `${metrics.uptime}s`,
                connections: metrics.connections,
                messages: metrics.totalMessages,
                errors: metrics.totalErrors,
                avgResponseTime: `${metrics.averageResponseTime}ms`,
                memoryUsed: `${Math.round(metrics.memoryUsage.used / 1024 / 1024)}MB`
            });
        }, interval);
    }
}

// Connection health checker
class ConnectionHealthChecker {
    constructor(io) {
        this.io = io;
        this.unhealthyConnections = new Set();
    }

    // Check connection health
    checkConnectionHealth() {
        const sockets = this.io.sockets.sockets;
        
        for (const [id, socket] of sockets) {
            if (!socket.connected) {
                this.unhealthyConnections.add(id);
                socket.disconnect(true);
            }
        }
    }

    // Start health monitoring
    startHealthCheck(interval = 30000) { // Default: 30 seconds
        setInterval(() => {
            this.checkConnectionHealth();
        }, interval);
    }
}

// Memory cleanup utility
class MemoryCleanup {
    constructor(users, userSockets, rateLimits, messageHistory) {
        this.users = users;
        this.userSockets = userSockets;
        this.rateLimits = rateLimits;
        this.messageHistory = messageHistory;
    }

    // Clean up stale data
    cleanup() {
        const now = Date.now();
        
        // Clean up expired rate limits
        for (const [socketId, limit] of this.rateLimits) {
            if (now > limit.resetTime + 60000) { // 1 minute grace period
                this.rateLimits.delete(socketId);
            }
        }
        
        // Ensure message history doesn't exceed limits
        const MAX_HISTORY = 100;
        while (this.messageHistory.length > MAX_HISTORY) {
            this.messageHistory.shift();
        }
        
        // Force garbage collection if available
        if (global.gc) {
            global.gc();
        }
    }

    // Start periodic cleanup
    startCleanup(interval = 300000) { // Default: 5 minutes
        setInterval(() => {
            this.cleanup();
        }, interval);
    }
}

module.exports = {
    PerformanceMonitor,
    ConnectionHealthChecker,
    MemoryCleanup
};
