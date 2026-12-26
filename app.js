// Placeholder app created with the site — replace it with your own.
// pm2 runs this from ecosystem.config.js; PORT is the port nginx proxies to.
import http from 'http';

const port = Number(process.env.PORT) || 3002;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<h1>esim.heimman.com</h1><p>Node ' + process.version + ' on port ' + port + '.</p>\n');
}).listen(port, '127.0.0.1', () => console.log('esim.heimman.com listening on 127.0.0.1:' + port));
