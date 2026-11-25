// Única conexión Socket.IO de la v2 (namespace /v2). El servidor sirve el cliente ESM.
import { io } from '/socket.io/socket.io.esm.min.js';

export const socket = io('/v2');
