const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');

const DATA_FILE = path.join(__dirname, 'data.json');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
const JWT_SECRET = process.env.JWT_SECRET || 'CHANGE_THIS_SECRET';
const ADMIN_CODE = process.env.ADMIN_CODE || 'ADMINKEY123'; // لتسجيل admin يجب معرفة هذا الكود

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// إعداد multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ts = Date.now();
    const name = `${ts}-${file.originalname.replace(/\s+/g,'_')}`;
    cb(null, name);
  }
});
const upload = multer({ storage });

// قراءة/كتابة بيانات
async function readData() {
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    return { users: [], courses: [], uploads: [], access: [] };
  }
}
async function writeData(data) {
  await fs.writeFile(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// توابع المصادقة
function generateToken(user) {
  return jwt.sign({ id: user.id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
}
async function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  const token = auth.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const data = await readData();
    const user = data.users.find(u => u.id === payload.id);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}
function adminOnly(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

// تسجيل
app.post('/api/register', async (req, res) => {
  const { name, email, password, role, adminCode } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Missing fields' });
  if (role === 'admin' && adminCode !== ADMIN_CODE) return res.status(403).json({ error: 'Invalid admin code' });
  const data = await readData();
  if (data.users.find(u => u.email === email)) return res.status(400).json({ error: 'Email exists' });
  const id = data.users.length ? Math.max(...data.users.map(u => u.id)) + 1 : 1;
  const hash = await bcrypt.hash(password, 10);
  const user = { id, name, email, password: hash, role: role === 'admin' ? 'admin' : 'student' };
  data.users.push(user);
  await writeData(data);
  const token = generateToken(user);
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role }, token });
});

// تسجيل دخول
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const data = await readData();
  const user = data.users.find(u => u.email === email);
  if (!user) return res.status(400).json({ error: 'Invalid credentials' });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(400).json({ error: 'Invalid credentials' });
  const token = generateToken(user);
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role }, token });
});

// الحصول على الدورات
app.get('/api/courses', async (req, res) => {
  const data = await readData();
  res.json(data.courses);
});

// إنشاء دورة مع ملف (admin)
app.post('/api/courses', authMiddleware, adminOnly, upload.single('file'), async (req, res) => {
  const { title, description, teacher } = req.body;
  if (!title) return res.status(400).json({ error: 'Title required' });
  const data = await readData();
  const id = data.courses.length ? Math.max(...data.courses.map(c => c.id)) + 1 : 1;
  const course = { id, title, description: description || '', teacher: teacher || '', file: null };
  if (req.file) {
    const upId = data.uploads.length ? Math.max(...data.uploads.map(u => u.id)) + 1 : 1;
    const uploadMeta = {
      id: upId,
      courseId: id,
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
      path: `/uploads/${req.file.filename}`
    };
    data.uploads.push(uploadMeta);
    course.file = uploadMeta.id;
  }
  data.courses.push(course);
  await writeData(data);
  res.status(201).json(course);
});

// منح صلاحية لمستخدم لرؤية دورة (admin)
app.post('/api/grant', authMiddleware, adminOnly, async (req, res) => {
  const { userId, courseId } = req.body;
  if (!userId || !courseId) return res.status(400).json({ error: 'Missing fields' });
  const data = await readData();
  const user = data.users.find(u => u.id === Number(userId));
  const course = data.courses.find(c => c.id === Number(courseId));
  if (!user || !course) return res.status(404).json({ error: 'User or course not found' });
  if (!data.access.find(a => a.userId === Number(userId) && a.courseId === Number(courseId))) {
    data.access.push({ userId: Number(userId), courseId: Number(courseId) });
    await writeData(data);
  }
  res.json({ ok: true });
});

// تنزيل/عرض ملف المحاضرة — يتطلب صلاحية أو admin
app.get('/api/courses/:id/file', authMiddleware, async (req, res) => {
  const courseId = Number(req.params.id);
  const data = await readData();
  const course = data.courses.find(c => c.id === courseId);
  if (!course) return res.status(404).json({ error: 'Course not found' });
  // admin يمكنه التحميل دائماً
  if (req.user.role !== 'admin') {
    const has = data.access.find(a => a.userId === req.user.id && a.courseId === courseId);
    if (!has) return res.status(403).json({ error: 'No access to this course' });
  }
  if (!course.file) return res.status(404).json({ error: 'No file for this course' });
  const upload = data.uploads.find(u => u.id === course.file);
  if (!upload) return res.status(404).json({ error: 'File not found' });
  const filePath = path.join(__dirname, 'public', 'uploads', upload.filename);
  res.sendFile(filePath);
});

// مسار بسيط لعرض المستخدمين والدورات (admin) - لمساعدة الواجهة
app.get('/api/admin-info', authMiddleware, adminOnly, async (req, res) => {
  const data = await readData();
  res.json({ users: data.users.map(u => ({ id: u.id, name: u.name, email: u.email, role: u.role })), courses: data.courses });
});

const PORT = process.env.PORT || 3000;
(async ()=> {
  // تأكد من وجود مجلد الرفع والملف
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  try {
    await fs.access(DATA_FILE);
  } catch (e) {
    await writeData({ users: [], courses: [], uploads: [], access: [] });
  }
  app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
})();
