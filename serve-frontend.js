const express = require('express');
const path = require('path');
const app = express();
const PORT = 3001;

// Serve static files from the frontend directory
app.use(express.static(path.join(__dirname, 'frontend')));

// Handle client-side routing for SPA (if needed)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'frontend', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Frontend server running on http://localhost:${PORT}`);
  console.log('Available pages:');
  console.log(`- Home: http://localhost:${PORT}/`);
  console.log(`- Gallery: http://localhost:${PORT}/pages/gallery.html`);
  console.log(`- Apply: http://localhost:${PORT}/pages/apply.html`);
  console.log(`- About: http://localhost:${PORT}/pages/about.html`);
  console.log(`- Programs: http://localhost:${PORT}/pages/programs.html`);
  console.log(`- Announcements: http://localhost:${PORT}/pages/announcements.html`);
});