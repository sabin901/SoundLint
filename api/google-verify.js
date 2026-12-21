export default function googleVerify(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send('google-site-verification: googlec58844fba3359ddb.html');
}
