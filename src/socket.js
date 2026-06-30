import { io } from 'socket.io-client';
import { getToken } from './api';

let socket;

export function connectSocket() {
  const token = getToken();
  if (!token) return null;
  if (socket?.connected) return socket;
  socket = io('/', {
    path: '/socket.io',
    auth: { token },
    transports: ['websocket', 'polling']
  });
  return socket;
}

export function disconnectSocket() {
  if (socket) socket.disconnect();
  socket = null;
}
