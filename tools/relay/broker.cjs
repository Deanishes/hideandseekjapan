const aedes = require('aedes')();
const http = require('http');
const ws = require('websocket-stream');
const server = http.createServer();
ws.createServer({ server }, aedes.handle);
server.listen(8883, () => console.log('broker on ws://localhost:8883'));
