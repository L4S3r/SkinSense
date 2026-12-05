// =====================================================
// Meloniq Skin Analyzer — Public Backend API Server
// =====================================================

import http from "http";
import { PORT } from "./src/config/index.js";
import { createApp } from "./src/app.js";

const app = createApp();
const server = http.createServer(app);

// Socket error handling
server.on("connection", (socket) => {
  socket.on("error", (err) => {
    if (["ECONNRESET", "ECONNABORTED", "EPIPE"].includes(err.code)) return;
    console.error("Connection socket error:", err);
  });
});

server.on("clientError", (err, socket) => {
  if (["ECONNRESET", "ECONNABORTED", "EPIPE"].includes(err.code)) {
    socket.destroy();
    return;
  }
  console.warn("Client connection error:", err.message);
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

// Process-level exception handlers
process.on("uncaughtException", (err) => {
  if (["ECONNRESET", "ECONNABORTED", "EPIPE"].includes(err.code)) {
    console.warn(`[Node Process] Handled socket error gracefully: ${err.message}`);
    return;
  }
  console.error("Uncaught Exception:", err);
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`\n Meloniq Backend API running on port ${PORT}`);
  console.log(`   Health Check   : http://localhost:${PORT}/api/health`);
  console.log(`   Analyze        : http://localhost:${PORT}/analyze\n`);
});
