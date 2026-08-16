 import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
  import {
    getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut, 
    updatePassword, reauthenticateWithCredential, EmailAuthProvider
  } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
  import {
    getFirestore, collection, onSnapshot, doc, updateDoc, deleteDoc, query, orderBy
  } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

  const app = initializeApp(window.__FIREBASE_CONFIG__);
  const auth = getAuth(app);
  const db = getFirestore(app);

  const COLLECTION_NAME = "registrations";
  const EDITABLE_FIELDS = ["eleve","niveau","parent","tel","type","message","consent","status"];
  const FIELD_LABELS = {
    eleve:"التلميذ", niveau:"المستوى", parent:"ولي الأمر", tel:"الهاتف",
    type:"النوع", message:"ملاحظة", consent:"موافقة على الشروط", status:"حالة التسجيل",
    date:"تاريخ التسجيل", source:"المصدر", createdAt:"أُنشئ في"
  };
  const STATUS_LABELS = {
    pending: { ar: '⏳ في الانتظار', fr: 'En attente', class: 'badge-pending' },
    confirmed: { ar: '✅ مؤكدة', fr: 'Confirmé', class: 'badge-confirme' },
    cancelled: { ar: '❌ ملغاة', fr: 'Annulé', class: 'badge-annule' }
  };

  let allDocs = [];
  let activeDocId = null;
  let editing = false;
  let currentTab = "all";

  // ---------- helpers ----------
  const $ = (id) => document.getElementById(id);
  function showToast(msg, isError = false){
    const t = $("toast");
    t.textContent = msg;
    t.style.borderColor = isError ? 'var(--danger)' : 'var(--border)';
    t.classList.add("show");
    setTimeout(()=> t.classList.remove("show"), 3000);
  }
  function fmtDate(v){
    try{
      const d = v?.toDate ? v.toDate() : new Date(v);
      if(isNaN(d)) return v || "—";
      return d.toLocaleString("ar-EG", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" });
    }catch(e){ return v || "—"; }
  }
  function isToday(v){
    try{
      const d = v?.toDate ? v.toDate() : new Date(v);
      const n = new Date();
      return d.toDateString() === n.toDateString();
    }catch(e){ return false; }
  }
  function getStatus(d){
    return d.status || 'pending';
  }
  function isConfirmed(d){ return getStatus(d) === 'confirmed'; }
  function isCancelled(d){ return getStatus(d) === 'cancelled'; }
  function isPending(d){ return getStatus(d) === 'pending'; }

  // ---------- auth ----------
  $("loginForm").addEventListener("submit", async (e)=>{
    e.preventDefault();
    const email = $("loginEmail").value.trim();
    const password = $("loginPassword").value;
    const errBox = $("loginError");
    errBox.style.display = "none";
    $("loginBtn").textContent = "⏳ جاري الدخول…";
    try{
      await signInWithEmailAndPassword(auth, email, password);
    }catch(err){
      errBox.textContent = "❌ فشل تسجيل الدخول — تحقق من البريد وكلمة السر";
      errBox.style.display = "block";
    }finally{
      $("loginBtn").textContent = "تسجيل الدخول";
    }
  });

  $("logoutBtn").addEventListener("click", ()=> signOut(auth));

  onAuthStateChanged(auth, (user)=>{
    $("loadingScreen").style.display = "none";
    if(user){
      $("loginScreen").style.display = "none";
      $("appScreen").style.display = "block";
      $("userEmail").textContent = user.email;
      startListening();
    } else {
      $("appScreen").style.display = "none";
      $("loginScreen").style.display = "flex";
    }
  });

  // ---------- Password Change ----------
  $("changePasswordBtn").addEventListener("click", ()=>{
    $("passwordModalOverlay").style.display = "flex";
    $("passwordError").style.display = "none";
    $("passwordChangeForm").reset();
    $("changePasswordSubmitBtn").textContent = "🔑 تغيير كلمة السر";
    $("changePasswordSubmitBtn").disabled = false;
  });

  $("passwordModalCloseBtn").addEventListener("click", ()=>{
    $("passwordModalOverlay").style.display = "none";
  });

  $("passwordModalOverlay").addEventListener("click", (e)=>{
    if(e.target.id === "passwordModalOverlay"){
      $("passwordModalOverlay").style.display = "none";
    }
  });

  $("passwordChangeForm").addEventListener("submit", async (e)=>{
    e.preventDefault();
    const user = auth.currentUser;
    if(!user){
      showToast("❌ يرجى تسجيل الدخول أولاً", true);
      return;
    }

    const currentPassword = $("currentPassword").value;
    const newPassword = $("newPassword").value;
    const confirmPassword = $("confirmNewPassword").value;
    const errorEl = $("passwordError");

    // Validation
    if(newPassword.length < 6){
      errorEl.textContent = "❌ كلمة السر الجديدة يجب أن تتكون من 6 أحرف على الأقل";
      errorEl.style.display = "block";
      return;
    }
    if(newPassword !== confirmPassword){
      errorEl.textContent = "❌ كلمة السر الجديدة وتأكيدها غير متطابقين";
      errorEl.style.display = "block";
      return;
    }

    errorEl.style.display = "none";
    const submitBtn = $("changePasswordSubmitBtn");
    submitBtn.textContent = "⏳ جاري التغيير…";
    submitBtn.disabled = true;

    try{
      // Re-authenticate first
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      
      // Update password
      await updatePassword(user, newPassword);
      
      showToast("✅ تم تغيير كلمة السر بنجاح!");
      $("passwordModalOverlay").style.display = "none";
      $("passwordChangeForm").reset();
    }catch(err){
      console.error(err);
      if(err.code === 'auth/wrong-password'){
        errorEl.textContent = "❌ كلمة السر الحالية غير صحيحة";
      } else if(err.code === 'auth/requires-recent-login'){
        errorEl.textContent = "❌ يرجى تسجيل الخروج ثم تسجيل الدخول مرة أخرى لتغيير كلمة السر";
      } else {
        errorEl.textContent = `❌ فشل تغيير كلمة السر: ${err.message}`;
      }
      errorEl.style.display = "block";
      showToast("❌ فشل تغيير كلمة السر", true);
    }finally{
      submitBtn.textContent = "🔑 تغيير كلمة السر";
      submitBtn.disabled = false;
    }
  });

  // ---------- data ----------
  let unsub = null;
  function startListening(){
    if(unsub) return;
    const q = query(collection(db, COLLECTION_NAME), orderBy("createdAt", "desc"));
    unsub = onSnapshot(q, (snap)=>{
      allDocs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      populateNiveauFilter();
      renderStats();
      renderTabs();
      renderTable();
    }, (err)=>{
      console.error(err);
      showToast("❌ تعذر تحميل البيانات — تحقق من Firestore Rules", true);
    });
  }

  function populateNiveauFilter(){
    const sel = $("filterNiveau");
    const current = sel.value;
    const levels = [...new Set(allDocs.map(d => d.niveau).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">كل المستويات</option>` + levels.map(l => `<option value="${l}">${l}</option>`).join("");
    sel.value = current;
  }

  function renderStats(){
    $("statTotal").textContent = allDocs.length;
    $("statToday").textContent = allDocs.filter(d => isToday(d.createdAt || d.date)).length;
    $("statConfirmed").textContent = allDocs.filter(d => isConfirmed(d)).length;
    $("statPending").textContent = allDocs.filter(d => isPending(d)).length;
  }

  function renderTabs(){
    const total = allDocs.length;
    const pending = allDocs.filter(d => isPending(d)).length;
    const confirmed = allDocs.filter(d => isConfirmed(d)).length;
    const cancelled = allDocs.filter(d => isCancelled(d)).length;
    $("tabAllCount").textContent = `(${total})`;
    $("tabPendingCount").textContent = `(${pending})`;
    $("tabConfirmedCount").textContent = `(${confirmed})`;
    $("tabCancelledCount").textContent = `(${cancelled})`;
  }

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener("click", ()=>{
      const tab = btn.dataset.tab;
      currentTab = tab;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderTable();
    });
  });

  function getFiltered(){
    const search = $("searchInput").value.trim().toLowerCase();
    const niveau = $("filterNiveau").value;
    const type = $("filterType").value;
    return allDocs.filter(d=>{
      const status = getStatus(d);
      if(currentTab === "pending" && status !== 'pending') return false;
      if(currentTab === "confirmed" && status !== 'confirmed') return false;
      if(currentTab === "cancelled" && status !== 'cancelled') return false;
      if(niveau && d.niveau !== niveau) return false;
      if(type && d.type !== type) return false;
      if(search){
        const hay = [d.eleve, d.parent, d.tel, d.message].filter(Boolean).join(" ").toLowerCase();
        if(!hay.includes(search)) return false;
      }
      return true;
    });
  }

  function renderTable(){
    const rows = getFiltered();
    const totalInTab = allDocs.filter(d => {
      const status = getStatus(d);
      if(currentTab === "pending") return status === 'pending';
      if(currentTab === "confirmed") return status === 'confirmed';
      if(currentTab === "cancelled") return status === 'cancelled';
      return true;
    }).length;
    $("resultCount").textContent = `${rows.length} من ${totalInTab}`;
    const body = $("tableBody");
    if(rows.length === 0){
      body.innerHTML = "";
      $("emptyState").style.display = "block";
      const labels = {
        all: "لا توجد تسجيلات",
        pending: "لا توجد تسجيلات في انتظار التأكيد",
        confirmed: "لا توجد تسجيلات مؤكدة",
        cancelled: "لا توجد تسجيلات ملغاة"
      };
      $("emptyTitle").textContent = labels[currentTab] || "لا توجد تسجيلات";
      return;
    }
    $("emptyState").style.display = "none";
    body.innerHTML = rows.map(d => {
      const status = getStatus(d);
      const statusInfo = STATUS_LABELS[status] || STATUS_LABELS.pending;
      const isCancelledStatus = status === 'cancelled';
      return `
      <tr data-id="${d.id}" class="${isCancelledStatus ? 'is-cancelled' : ''}">
        <td data-label="التلميذ">
          <div class="name-cell">
            <span class="primary font-arabic">${escapeHtml(d.eleve || "—")}</span>
            <span class="secondary">${d.source || ""}</span>
          </div>
        </td>
        <td data-label="المستوى" class="font-arabic">${escapeHtml(d.niveau || "—")}</td>
        <td data-label="ولي الأمر" class="font-arabic">${escapeHtml(d.parent || "—")}</td>
        <td data-label="الهاتف" class="tel-cell">${escapeHtml(d.tel || "—")}</td>
        <td data-label="النوع">
          <span class="badge ${d.type === "presentiel" ? "badge-presentiel" : "badge-distanciel"}">
            ${d.type === "presentiel" ? "🏫 حضوري" : "💻 عن بعد"}
          </span>
        </td>
        <td data-label="التاريخ" class="date-cell">${fmtDate(d.createdAt || d.date)}</td>
        <td data-label="الموافقة">
          <span class="consent-dot ${d.consent ? "consent-yes" : "consent-no"}"></span>${d.consent ? "نعم" : "لا"}
        </td>
        <td data-label="الحالة">
          <span class="badge ${statusInfo.class}">
            ${statusInfo.ar}
          </span>
        </td>
        <td>
          <div class="row-actions">
            <button class="icon-btn success" data-action="confirm" data-id="${d.id}" title="تأكيد" ${status === 'confirmed' ? 'disabled' : ''}>✅</button>
            <button class="icon-btn" data-action="pending" data-id="${d.id}" title="في انتظار التأكيد" ${status === 'pending' ? 'disabled' : ''}>⏳</button>
            <button class="icon-btn danger" data-action="cancel" data-id="${d.id}" title="إلغاء" ${status === 'cancelled' ? 'disabled' : ''}>❌</button>
            <button class="icon-btn danger" data-action="delete" data-id="${d.id}" title="حذف">🗑</button>
          </div>
        </td>
      </tr>
    `}).join("");
  }

  function escapeHtml(s){
    return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  }

  $("searchInput").addEventListener("input", renderTable);
  $("filterNiveau").addEventListener("change", renderTable);
  $("filterType").addEventListener("change", renderTable);

  // Row click & action buttons
  $("tableBody").addEventListener("click", async (e)=>{
    const delBtn = e.target.closest('[data-action="delete"]');
    const confirmBtn = e.target.closest('[data-action="confirm"]');
    const pendingBtn = e.target.closest('[data-action="pending"]');
    const cancelBtn = e.target.closest('[data-action="cancel"]');
    
    if(delBtn){
      openConfirmDelete(delBtn.dataset.id);
      return;
    }
    if(confirmBtn){
      const id = confirmBtn.dataset.id;
      await updateStatus(id, 'confirmed', '✅ تم تأكيد التسجيل بنجاح');
      return;
    }
    if(pendingBtn){
      const id = pendingBtn.dataset.id;
      await updateStatus(id, 'pending', '⏳ تم تغيير الحالة إلى "في انتظار التأكيد"');
      return;
    }
    if(cancelBtn){
      const id = cancelBtn.dataset.id;
      await updateStatus(id, 'cancelled', '❌ تم إلغاء التسجيل');
      return;
    }
    
    const tr = e.target.closest("tr[data-id]");
    if(tr) openModal(tr.dataset.id);
  });

  async function updateStatus(id, newStatus, successMsg){
    try{
      await updateDoc(doc(db, COLLECTION_NAME, id), { status: newStatus });
      showToast(successMsg);
    }catch(err){
      console.error(err);
      showToast("❌ فشل تحديث الحالة", true);
    }
  }

  // ---------- modal ----------
  function openModal(id){
    const d = allDocs.find(x => x.id === id);
    if(!d) return;
    activeDocId = id;
    editing = false;
    $("editToggleBtn").textContent = "✏️ تعديل";
    $("editToggleBtn").style.display = "inline-flex";
    $("saveBtn").style.display = "none";
    $("modalTitle").textContent = d.eleve || "تفاصيل التسجيل";

    const status = getStatus(d);
    const statusInfo = STATUS_LABELS[status] || STATUS_LABELS.pending;

    let html = `
      <div style="text-align:center; margin-bottom:20px; padding:12px; background:var(--bg-2); border-radius:var(--radius-sm);">
        <span class="badge ${statusInfo.class}" style="font-size:16px; padding:8px 20px;">
          الحالة: ${statusInfo.ar}
        </span>
        <div style="margin-top:12px; display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
          <button class="status-btn confirmed" data-status="confirmed" ${status === 'confirmed' ? 'disabled' : ''}>✅ تأكيد</button>
          <button class="status-btn pending" data-status="pending" ${status === 'pending' ? 'disabled' : ''}>⏳ في الانتظار</button>
          <button class="status-btn cancelled" data-status="cancelled" ${status === 'cancelled' ? 'disabled' : ''}>❌ إلغاء</button>
        </div>
      </div>
      <div class="grid-2">
    `;
    
    const fields = [
      ["eleve","text"], ["niveau","text"], ["parent","text"], ["tel","text"],
      ["type","select"], ["consent","boolean"], ["message","textarea"],
    ];
    
    fields.forEach(([key,type_])=>{
      const val = d[key];
      html += `<div class="mfield" data-key="${key}" style="${key==='message' ? 'grid-column:1/-1;' : ''}">
        <label>${FIELD_LABELS[key]}</label>
        <div class="value font-arabic">${renderDisplayValue(key, val)}</div>
        ${renderInput(key,type_,val)}
      </div>`;
    });
    html += `</div>
      <div class="mfield" style="margin-top:4px;">
        <label>${FIELD_LABELS.date}</label>
        <div class="value date-cell">${fmtDate(d.createdAt || d.date)}</div>
      </div>
      <div class="mfield">
        <label>${FIELD_LABELS.source}</label>
        <div class="value">${escapeHtml(d.source || "—")}</div>
      </div>`;
    $("modalBody").innerHTML = html;

    // Status quick-change buttons in modal
    document.querySelectorAll('.status-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const newStatus = btn.dataset.status;
        await updateStatus(activeDocId, newStatus, `✅ تم تغيير الحالة إلى ${STATUS_LABELS[newStatus].ar}`);
        closeModal();
      });
    });

    $("modalOverlay").style.display = "flex";
  }

  function renderDisplayValue(key, val){
    if(key === "consent") return val ? "✅ نعم" : "❌ لا";
    if(key === "status"){
      const info = STATUS_LABELS[val] || STATUS_LABELS.pending;
      return info.ar;
    }
    return escapeHtml(val ?? "—");
  }

  function renderInput(key, type_, val){
    if(type_ === "select"){
      return `<select data-field="${key}">
        <option value="presentiel" ${val==='presentiel'?'selected':''}>🏫 حضوري</option>
        <option value="distanciel" ${val==='distanciel'?'selected':''}>💻 عن بعد</option>
      </select>`;
    }
    if(type_ === "boolean"){
      return `<select data-field="${key}">
        <option value="true" ${val?'selected':''}>✅ نعم</option>
        <option value="false" ${!val?'selected':''}>❌ لا</option>
      </select>`;
    }
    if(type_ === "textarea"){
      return `<textarea data-field="${key}">${escapeHtml(val ?? "")}</textarea>`;
    }
    return `<input type="text" data-field="${key}" value="${escapeHtml(val ?? "")}" class="font-arabic">`;
  }

  $("modalCloseBtn").addEventListener("click", closeModal);
  $("modalOverlay").addEventListener("click", (e)=>{ if(e.target.id === "modalOverlay") closeModal(); });
  function closeModal(){
    $("modalOverlay").style.display = "none";
    activeDocId = null;
    editing = false;
  }

  $("editToggleBtn").addEventListener("click", ()=>{
    editing = !editing;
    document.querySelectorAll("#modalBody .mfield").forEach(el => el.classList.toggle("editing", editing));
    $("editToggleBtn").style.display = editing ? "none" : "inline-flex";
    $("saveBtn").style.display = editing ? "inline-flex" : "none";
  });

  $("saveBtn").addEventListener("click", async ()=>{
    if(!activeDocId) return;
    const updates = {};
    document.querySelectorAll("#modalBody [data-field]").forEach(el=>{
      const key = el.dataset.field;
      let val = el.value;
      if(key === "consent") val = (val === "true");
      updates[key] = val;
    });
    $("saveBtn").textContent = "⏳ جاري الحفظ…";
    try{
      await updateDoc(doc(db, COLLECTION_NAME, activeDocId), updates);
      showToast("✅ تم الحفظ بنجاح");
      closeModal();
    }catch(err){
      console.error(err);
      showToast("❌ فشل الحفظ — تحقق من الصلاحيات", true);
    }finally{
      $("saveBtn").textContent = "💾 حفظ";
    }
  });

  // ---------- delete ----------
  let pendingDeleteId = null;
  function openConfirmDelete(id){
    pendingDeleteId = id;
    $("confirmOverlay").style.display = "flex";
  }
  $("deleteTriggerBtn").addEventListener("click", ()=>{
    if(activeDocId) openConfirmDelete(activeDocId);
  });
  $("cancelDeleteBtn").addEventListener("click", ()=>{
    $("confirmOverlay").style.display = "none";
    pendingDeleteId = null;
  });
  $("confirmOverlay").addEventListener("click", (e)=>{
    if(e.target.id === "confirmOverlay"){ $("confirmOverlay").style.display = "none"; pendingDeleteId = null; }
  });
  $("confirmDeleteBtn").addEventListener("click", async ()=>{
    if(!pendingDeleteId) return;
    try{
      await deleteDoc(doc(db, COLLECTION_NAME, pendingDeleteId));
      showToast("🗑 تم الحذف بنجاح");
    }catch(err){
      console.error(err);
      showToast("❌ فشل الحذف — تحقق من الصلاحيات", true);
    }finally{
      $("confirmOverlay").style.display = "none";
      closeModal();
      pendingDeleteId = null;
    }
  });