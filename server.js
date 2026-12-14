require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const db = new Database('prepshelf.db');
const PORT = process.env.PORT || 3000;

// Security headers & body parsing
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'fallback-dev-secret-change-me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 24,
    },
  })
);

// Initialize SQLite tables (Parameterized queries prevent SQL Injection)
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    dietary_note TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    ingredients TEXT DEFAULT '',
    category TEXT NOT NULL DEFAULT 'meal',
    protein_grams INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// Seed default admin account if database is empty (admin / Admin123!)
const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
if (userCount === 0) {
  const hash = bcrypt.hashSync('Admin123!', 12);
  db.prepare('INSERT INTO users (username, password_hash, role, dietary_note) VALUES (?, ?, ?, ?)').run(
    'admin',
    hash,
    'admin',
    'Head Kitchen Admin'
  );
}

// Middleware: Authentication & Role-Based Access Control
function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please log in to continue.' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.userId || req.session.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  next();
}

function validateText(str, min, max) {
  return typeof str === 'string' && str.trim().length >= min && str.trim().length <= max;
}

// --- FEATURE 1: User Registration ---
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  if (!validateText(username, 3, 25) || !/^[a-zA-Z0-9_]+$/.test(username.trim())) {
    return res.status(400).json({ error: 'Username must be 3–25 letters, numbers, or underscores.' });
  }
  if (!validateText(password, 8, 64)) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  try {
    const hash = await bcrypt.hash(password, 12);
    const info = db
      .prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)')
      .run(username.trim(), hash, 'user');

    req.session.userId = info.lastInsertRowid;
    req.session.username = username.trim();
    req.session.role = 'user';

    res.status(201).json({
      id: info.lastInsertRowid,
      username: req.session.username,
      role: 'user',
      dietary_note: '',
    });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'That username is already taken.' });
    }
    res.status(500).json({ error: 'Could not create account.' });
  }
});

// --- FEATURE 2: User Login ---
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!validateText(username, 1, 50) || !validateText(password, 1, 100)) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  req.session.userId = user.id;
  req.session.username = user.username;
  req.session.role = user.role;

  res.json({
    id: user.id,
    username: user.username,
    role: user.role,
    dietary_note: user.dietary_note,
  });
});

// --- FEATURE 3: User Logout ---
app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ message: 'Logged out successfully.' });
  });
});

// --- FEATURE 4 & 5: Session Check & Dietary Note Update ---
app.get('/api/me', requireAuth, (req, res) => {
  const user = db
    .prepare('SELECT id, username, role, dietary_note FROM users WHERE id = ?')
    .get(req.session.userId);
  res.json(user);
});

app.put('/api/me/note', requireAuth, (req, res) => {
  const { dietary_note } = req.body;
  if (typeof dietary_note !== 'string' || dietary_note.length > 200) {
    return res.status(400).json({ error: 'Dietary note must be 200 characters or fewer.' });
  }
  db.prepare('UPDATE users SET dietary_note = ? WHERE id = ?').run(
    dietary_note.trim(),
    req.session.userId
  );
  res.json({ dietary_note: dietary_note.trim() });
});

// --- FEATURES 7, 11, 12, 13: Read, Filter & Search Recipes ---
app.get('/api/recipes', requireAuth, (req, res) => {
  const { favorite = 'all', category = 'all', q = '' } = req.query;
  let sql = 'SELECT * FROM recipes WHERE user_id = ?';
  const params = [req.session.userId];

  if (favorite === 'favorites') {
    sql += ' AND favorite = 1';
  }
  if (['breakfast', 'meal', 'baking', 'snack'].includes(category)) {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (q.trim()) {
    sql += ' AND (title LIKE ? OR ingredients LIKE ?)';
    const term = `%${q.trim()}%`;
    params.push(term, term);
  }

  sql += ' ORDER BY favorite DESC, id DESC';
  const recipes = db.prepare(sql).all(...params);
  res.json(recipes);
});

// --- FEATURE 6: Create Recipe ---
app.post('/api/recipes', requireAuth, (req, res) => {
  const { title, ingredients = '', category = 'meal', protein_grams = 0 } = req.body;
  if (!validateText(title, 1, 120)) {
    return res.status(400).json({ error: 'Recipe title must be 1–120 characters.' });
  }
  if (!['breakfast', 'meal', 'baking', 'snack'].includes(category)) {
    return res.status(400).json({ error: 'Invalid category.' });
  }
  if (typeof ingredients !== 'string' || ingredients.length > 600) {
    return res.status(400).json({ error: 'Ingredients list cannot exceed 600 characters.' });
  }
  const protein = Math.max(0, Math.min(500, parseInt(protein_grams, 10) || 0));

  const info = db
    .prepare(
      'INSERT INTO recipes (user_id, title, ingredients, category, protein_grams) VALUES (?, ?, ?, ?, ?)'
    )
    .run(req.session.userId, title.trim(), ingredients.trim(), category, protein);

  const created = db.prepare('SELECT * FROM recipes WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(created);
});

// --- FEATURES 8 & 10: Edit Recipe & Toggle Favorite ---
app.put('/api/recipes/:id', requireAuth, (req, res) => {
  const recipe = db
    .prepare('SELECT * FROM recipes WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.session.userId);

  if (!recipe) {
    return res.status(404).json({ error: 'Recipe not found.' });
  }

  const title = req.body.title !== undefined ? req.body.title.trim() : recipe.title;
  const ingredients =
    req.body.ingredients !== undefined ? req.body.ingredients.trim() : recipe.ingredients;
  const category = req.body.category !== undefined ? req.body.category : recipe.category;
  const protein_grams =
    req.body.protein_grams !== undefined
      ? Math.max(0, Math.min(500, parseInt(req.body.protein_grams, 10) || 0))
      : recipe.protein_grams;
  const favorite =
    req.body.favorite !== undefined ? (req.body.favorite ? 1 : 0) : recipe.favorite;

  if (!validateText(title, 1, 120) || !['breakfast', 'meal', 'baking', 'snack'].includes(category)) {
    return res.status(400).json({ error: 'Invalid recipe details provided.' });
  }

  db.prepare(
    'UPDATE recipes SET title = ?, ingredients = ?, category = ?, protein_grams = ?, favorite = ? WHERE id = ?'
  ).run(title, ingredients, category, protein_grams, favorite, recipe.id);

  res.json(db.prepare('SELECT * FROM recipes WHERE id = ?').get(recipe.id));
});

// --- FEATURE 9: Delete Recipe ---
app.delete('/api/recipes/:id', requireAuth, (req, res) => {
  const info = db
    .prepare('DELETE FROM recipes WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.session.userId);

  if (info.changes === 0) {
    return res.status(404).json({ error: 'Recipe not found.' });
  }
  res.json({ deleted: true });
});

// --- FEATURE 14: Export Recipes to JSON ---
app.get('/api/recipes/export', requireAuth, (req, res) => {
  const recipes = db
    .prepare(
      'SELECT title, ingredients, category, protein_grams, favorite, created_at FROM recipes WHERE user_id = ?'
    )
    .all(req.session.userId);

  res.setHeader('Content-Disposition', 'attachment; filename="prepshelf-recipes.json"');
  res.json(recipes);
});

// --- FEATURE 15: Admin User & Role Management ---
app.get('/api/admin/users', requireAdmin, (req, res) => {
  const users = db
    .prepare('SELECT id, username, role, dietary_note FROM users ORDER BY id ASC')
    .all();
  res.json(users);
});

app.put('/api/admin/users/:id/role', requireAdmin, (req, res) => {
  const { role } = req.body;
  if (!['user', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }
  if (Number(req.params.id) === req.session.userId) {
    return res.status(400).json({ error: 'You cannot change your own role.' });
  }
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.id);
  res.json({ updated: true });
});

app.listen(PORT, () => {
  console.log(`PrepShelf running at http://localhost:${PORT}`);
});