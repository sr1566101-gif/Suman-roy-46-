const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const COLORS = ["red", "green", "yellow", "blue"];
const rooms = {};

function createRoom(roomId) {
  rooms[roomId] = {
    id: roomId,
    players: [],
    turnIndex: 0,
    lastDice: null,
    waitingForMove: false
  };
  return rooms[roomId];
}

io.on("connection", (socket) => {
  socket.on("join_room", ({ roomId, name }) => {
    const cleanRoom = (roomId || "").trim().toUpperCase();
    if (!cleanRoom) return;

    const room = rooms[cleanRoom] || createRoom(cleanRoom);
    if (room.players.length >= 4) {
      socket.emit("error_msg", "Room full hai (max 4 players).");
      return;
    }

    const usedColors = new Set(room.players.map((p) => p.color));
    const color = COLORS.find((c) => !usedColors.has(c));

    const player = {
      id: socket.id,
      name: (name || "Player").trim().slice(0, 16),
      color,
      tokens: [-1, -1, -1, -1]
    };

    room.players.push(player);
    socket.join(cleanRoom);
    socket.data.roomId = cleanRoom;

    io.to(cleanRoom).emit("room_state", room);
  });

  socket.on("roll_dice", () => {
    const roomId = socket.data.roomId;
    const room = rooms[roomId];
    if (!room || room.players.length < 2) return;

    const currentPlayer = room.players[room.turnIndex];
    if (!currentPlayer || currentPlayer.id !== socket.id) return;
    if (room.waitingForMove) return;

    const dice = Math.floor(Math.random() * 6) + 1;
    room.lastDice = dice;

    const canMoveAny = currentPlayer.tokens.some(
      (pos) => (pos === -1 && dice === 6) || (pos >= 0 && pos + dice <= 56)
    );

    io.to(roomId).emit("dice_rolled", {
      playerId: socket.id,
      color: currentPlayer.color,
      dice,
      canMoveAny
    });

    if (!canMoveAny) {
      room.turnIndex = (room.turnIndex + 1) % room.players.length;
      room.waitingForMove = false;
      io.to(roomId).emit("room_state", room);
    } else {
      room.waitingForMove = true;
    }
  });

  socket.on("move_token", ({ tokenIndex }) => {
    const roomId = socket.data.roomId;
    const room = rooms[roomId];
    if (!room || !room.waitingForMove) return;

    const currentPlayer = room.players[room.turnIndex];
    if (!currentPlayer || currentPlayer.id !== socket.id) return;

    const dice = room.lastDice;
    const pos = currentPlayer.tokens[tokenIndex];
    if (pos === undefined) return;

    if (pos === -1) {
      if (dice !== 6) return;
      currentPlayer.tokens[tokenIndex] = 0;
    } else {
      if (pos + dice > 56) return;
      currentPlayer.tokens[tokenIndex] = pos + dice;
    }

    room.waitingForMove = false;

    if (dice !== 6) {
      room.turnIndex = (room.turnIndex + 1) % room.players.length;
    }

    io.to(roomId).emit("room_state", room);
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    const room = rooms[roomId];
    if (!room) return;

    room.players = room.players.filter((p) => p.id !== socket.id);
    if (room.players.length === 0) {
      delete rooms[roomId];
      return;
    }
    room.turnIndex = room.turnIndex % room.players.length;
    room.waitingForMove = false;
    io.to(roomId).emit("room_state", room);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Ludo server running on http://localhost:${PORT}`));
