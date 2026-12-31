#!/usr/bin/env node
// Zero-dependency static HTTP server for Your Year Planner & Notes (including iPad over Wi-Fi).
// Usage: node tools/serve.js   (or PORT=8080 node tools/serve.js)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const HOST = '0.0.0.0';
const PORT = Number(process.env.PORT) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function isInsideRoot(target) {
  return target === ROOT || target.startsWith(ROOT + path.sep);
}

function sendError(res, code, msg) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(msg);
}

function resolveFile(urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(String(urlPath || '/').split('?')[0].split('#')[0]);
  } catch (e) {
    return { error: 400, msg: 'Bad Request' };
  }
  if (pathname.includes('\0')) return { error: 400, msg: 'Bad Request' };

  const rel = pathname.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT, rel);
  if (!isInsideRoot(resolved)) return { error: 403, msg: 'Forbidden' };
  return { filePath: resolved };
}

function serveFile(res, method, target) {
  fs.realpath(target, function (realErr, realTarget) {
    if (realErr || !isInsideRoot(realTarget)) {
      sendError(res, realErr && realErr.code === 'ENOENT' ? 404 : 403, realErr && realErr.code === 'ENOENT' ? 'Not Found' : 'Forbidden');
      return;
    }
    fs.stat(realTarget, function (statErr, stat) {
      if (statErr || !stat.isFile()) {
        sendError(res, 404, 'Not Found');
        return;
      }
      const ext = path.extname(realTarget).toLowerCase();
      const contentType = MIME[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Cache-Control': 'no-cache'
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(realTarget);
      stream.on('error', function () {
        if (!res.headersSent) sendError(res, 500, 'Internal Server Error');
        else res.destroy();
      });
      stream.pipe(res);
    });
  });
}

const server = http.createServer(function (req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendError(res, 405, 'Method Not Allowed');
    return;
  }
  const result = resolveFile(req.url);
  if (result.error) {
    sendError(res, result.error, result.msg);
    return;
  }
  fs.stat(result.filePath, function (err, stat) {
    if (err) {
      sendError(res, err.code === 'ENOENT' ? 404 : 403, err.code === 'ENOENT' ? 'Not Found' : 'Forbidden');
      return;
    }
    if (stat.isDirectory()) {
      const indexFile = path.join(result.filePath, 'index.html');
      if (!isInsideRoot(indexFile)) {
        sendError(res, 403, 'Forbidden');
        return;
      }
      serveFile(res, req.method, indexFile);
      return;
    }
    serveFile(res, req.method, result.filePath);
  });
});

function getLanIPv4() {
  const ifaces = os.networkInterfaces();
  const addrs = [];
  Object.keys(ifaces).forEach(function (name) {
    (ifaces[name] || []).forEach(function (info) {
      const isV4 = info.family === 'IPv4' || info.family === 4;
      if (isV4 && !info.internal && info.address) {
        addrs.push({ name: name, address: info.address });
      }
    });
  });
  return addrs;
}

server.listen(PORT, HOST, function () {
  const addr = server.address();
  const port = addr && typeof addr === 'object' ? addr.port : PORT;
  console.log('\nYour Year Planner & Notes is running:\n');
  console.log('  Local (this Mac):');
  console.log('    Planner : http://localhost:' + port + '/');
  console.log('    Notes   : http://localhost:' + port + '/notes.html');
  const lans = getLanIPv4();
  if (lans.length) {
    console.log('\n  Wi-Fi / LAN (open on iPad Safari):');
    lans.forEach(function (item) {
      console.log('    Planner (' + item.name + ') : http://' + item.address + ':' + port + '/');
      console.log('    Notes   (' + item.name + ') : http://' + item.address + ':' + port + '/notes.html');
    });
  } else {
    console.log('\n  No external IPv4 LAN interface detected.');
  }
  console.log('\nPress Ctrl+C to stop.\n');
});

function shutdown() {
  server.close(function () { process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
