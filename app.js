async function fetchCourses() {
  const res = await fetch('/api/courses');
  return res.json();
}

const msgEl = document.getElementById('msg');
function showMessage(t, ok=true){ msgEl.textContent=t; msgEl.style.color=ok?'green':'red'; setTimeout(()=>msgEl.textContent='',3000); }

function token() { return localStorage.getItem('token'); }
function setUser(u, t) { if (t) localStorage.setItem('token', t); document.getElementById('user-info').textContent = u ? `${u.name} (${u.role})` : ''; document.getElementById('admin-section').style.display = u && u.role==='admin' ? 'block' : 'none'; }

async function fetchJSON(url, opts={}) {
  opts.headers = opts.headers || {};
  if (token()) opts.headers['Authorization'] = 'Bearer ' + token();
  const res = await fetch(url, opts);
  if (res.ok) return res.json();
  const err = await res.json().catch(()=>({ error: 'Error' }));
  throw err;
}

document.getElementById('register-form').addEventListener('submit', async e=>{
  e.preventDefault();
  const f = e.target;
  const data = { name: f.name.value, email: f.email.value, password: f.password.value, role: f.role.value, adminCode: f.adminCode.value };
  try {
    const res = await fetch('/api/register',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data) });
    const j = await res.json();
    if (!res.ok) throw j;
    setUser(j.user, j.token);
    showMessage('تم التسجيل');
    loadAll();
  } catch (err) { showMessage(err.error||'خطأ', false); }
});

document.getElementById('login-form').addEventListener('submit', async e=>{
  e.preventDefault();
  const f = e.target;
  try {
    const res = await fetch('/api/login',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email: f.email.value, password: f.password.value }) });
    const j = await res.json();
    if (!res.ok) throw j;
    setUser(j.user, j.token);
    showMessage('تم الدخول');
    loadAll();
  } catch (err) { showMessage(err.error||'خطأ', false); }
});

document.getElementById('logout-btn').addEventListener('click', ()=>{ localStorage.removeItem('token'); setUser(null); });

async function loadAll(){
  try {
    const courses = await fetchJSON('/api/courses');
    const list = document.getElementById('courses-list'); list.innerHTML='';
    courses.forEach(c=>{
      const li = document.createElement('li');
      li.textContent = `${c.title} — ${c.teacher}`;
      const btn = document.createElement('button');
      btn.textContent = 'عرض المحاضرة';
      btn.onclick = async ()=> {
        try {
          const res = await fetch(`/api/courses/${c.id}/file`, { headers: { 'Authorization': 'Bearer ' + token() } });
          if (res.status === 403) { showMessage('ليس لديك صلاحية', false); return; }
          if (!res.ok) { const e = await res.json(); showMessage(e.error||'خطأ', false); return; }
          // تنزيل الملف
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          // حاول استخلاص اسم الملف من header أو استخدم title
          const contentDisposition = res.headers.get('content-disposition');
          let filename = c.title + '-file';
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch (err) { showMessage('خطأ في التحميل', false); }
      };
      li.appendChild(btn);
      list.appendChild(li);
    });
  } catch (err) {
    console.log(err);
  }

  // لو كنت admin، احمل قائمة المستخدمين والدورات لخيارات المنح
  try {
    const adminInfo = await fetchJSON('/api/admin-info');
    const userSelect = document.getElementById('user-select');
    const courseSelect = document.getElementById('course-select');
    userSelect.innerHTML = ''; courseSelect.innerHTML = '';
    adminInfo.users.forEach(u => { const o = document.createElement('option'); o.value = u.id; o.textContent = `${u.name} (${u.email})`; userSelect.appendChild(o); });
    adminInfo.courses.forEach(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.title; courseSelect.appendChild(o); });
  } catch (e) { /* ليس admin أو خطأ */ }
}

document.getElementById('course-form').addEventListener('submit', async e=>{
  e.preventDefault();
  const f = e.target;
  const formData = new FormData();
  formData.append('title', f.title.value);
  formData.append('teacher', f.teacher.value);
  formData.append('description', f.description.value);
  if (f.file.files[0]) formData.append('file', f.file.files[0]);
  try {
    const res = await fetch('/api/courses', { method:'POST', headers: { 'Authorization': 'Bearer ' + token() }, body: formData });
    if (!res.ok) { const j = await res.json(); throw j; }
    showMessage('تمت إضافة الدورة');
    f.reset();
    loadAll();
  } catch (err) { showMessage(err.error||'خطأ', false); }
});

document.getElementById('grant-form').addEventListener('submit', async e=>{
  e.preventDefault();
  const userId = document.getElementById('user-select').value;
  const courseId = document.getElementById('course-select').value;
  try {
    await fetchJSON('/api/grant', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ userId, courseId }) });
    showMessage('تم منح الصلاحية');
  } catch (err) { showMessage(err.error||'خطأ', false); }
});

// حاول استرجاع بيانات المستخدم من التوكين عند فتح الصفحة
(async()=>{
  const t = token();
  if (!t) { loadAll(); return; }
  try {
    // غير متوفر endpoint للتحقق المباشر، لكن سنجرب دخول admin-info أو courses
    // هنا نطلب courses فقط ثم نستعلم admin-info لاحقاً
    // افترض أن التوكن صالح — لا نملك معلومات المستخدم بدون فك التوكن في العميل
    // لذلك نتحقق عمليا من واجهة admin-info لاحقاً
    setUser({ name: 'مستخدم', role: 'student' }, t);
  } catch(e) {}
  loadAll();
})();
