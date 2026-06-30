import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, formatDate, money, setToken, short } from './api';
import { connectSocket, disconnectSocket } from './socket';
import './styles.css';

function navigate(hash) {
  window.location.hash = hash;
}

function useHashRoute() {
  const [hash, setHash] = useState(window.location.hash || '#/');
  useEffect(() => {
    const onHash = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  return { hash, page: parts[0] || 'home', id: parts[1] || null };
}

function useAuth() {
  const [user, setUser] = useState(null);
  const [counters, setCounters] = useState({ unreadMessages: 0 });
  const [loading, setLoading] = useState(true);

  async function refresh() {
    try {
      const data = await api('/api/auth/me');
      setUser(data.user);
      setCounters(data.counters);
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    if (!user) {
      disconnectSocket();
      return;
    }
    const socket = connectSocket();
    if (!socket) return;
    const bumpMessage = (payload) => setCounters((c) => ({ ...c, unreadMessages: payload.unreadMessages ?? c.unreadMessages + 1 }));
    socket.on('message:notify', bumpMessage);
    return () => {
      socket.off('message:notify', bumpMessage);
    };
  }, [user?.id]);

  return { user, setUser, counters, setCounters, loading, refresh };
}

function App() {
  const route = useHashRoute();
  const auth = useAuth();
  const [toast, setToast] = useState('');

  function notify(message) {
    setToast(message);
    setTimeout(() => setToast(''), 3500);
  }

  const ctx = { ...auth, notify };
  let page = <Home ctx={ctx} />;
  if (route.page === 'product') page = <ProductDetailV2 id={route.id} ctx={ctx} />;
  if (route.page === 'login') page = <AuthPageV2 mode="login" ctx={ctx} />;
  if (route.page === 'register') page = <AuthPageV2 mode="register" ctx={ctx} />;
  if (route.page === 'profile') page = <Protected user={auth.user}><ProfileV2 ctx={ctx} /></Protected>;
  if (route.page === 'shops') page = route.id ? <ShopDetail id={route.id} ctx={ctx} /> : <ShopsPage ctx={ctx} />;
  if (route.page === 'shop-settings') page = <RoleGate user={auth.user} roles={['shop']}><ShopSettings ctx={ctx} /></RoleGate>;
  if (route.page === 'product-form') page = <Protected user={auth.user}><ProductWizard id={route.id} ctx={ctx} /></Protected>;
  if (route.page === 'moderation') page = <RoleGate user={auth.user} roles={['moderator', 'admin']}><Moderation ctx={ctx} /></RoleGate>;
  if (route.page === 'admin') page = <RoleGate user={auth.user} roles={['admin']}><AdminPanel ctx={ctx} /></RoleGate>;
  if (route.page === 'chats') page = <Protected user={auth.user}><ChatsV2 id={route.id} ctx={ctx} /></Protected>;

  return (
    <>
      <Layout ctx={ctx}><div className="pageTransition" key={route.hash}>{auth.loading ? <Loader /> : page}</div></Layout>
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}

function Layout({ children, ctx }) {
  const { user, counters } = ctx;
  function logout() {
    setToken(null);
    disconnectSocket();
    ctx.setUser(null);
    navigate('#/');
  }
  return (
    <div>
      <header className="topbar">
        <a className="brand" href="#/" aria-label="VapeMarket"><img className="brandlogo" src="/logo.svg" alt="" /><span className="brandname">Vape<span className="brandaccent">Market</span></span></a>
        <nav className="nav">
          <a href="#/">Товары</a>
          <a href="#/shops">Шопы</a>
          {user && <a href="#/profile">Профиль</a>}
          {user?.role === 'shop' && <a href="#/shop-settings">Настройка шопа</a>}
          {user && <a href="#/chats">Чаты {counters.unreadMessages > 0 && <b>{counters.unreadMessages}</b>}</a>}
          {['moderator', 'admin'].includes(user?.role) && <a href="#/moderation">Модерация</a>}
          {user?.role === 'admin' && <a href="#/admin">Админ</a>}
          {!user && <a href="#/login">Войти</a>}
          {!user && <a className="btn small" href="#/register">Регистрация</a>}
          {user && <button className="linkbtn" onClick={logout}>Выйти</button>}
        </nav>
      </header>
      <main className="container">{children}</main>
    </div>
  );
}

function Protected({ user, children }) {
  if (!user) return <Empty title="Нужен вход" text="Авторизуйтесь, чтобы открыть этот раздел." action={<a className="btn" href="#/login">Войти</a>} />;
  return children;
}

function RoleGate({ user, roles, children }) {
  if (!user) return <Protected user={user}>{children}</Protected>;
  if (!roles.includes(user.role)) return <Empty title="Недостаточно прав" text="Этот раздел доступен только указанным ролям." />;
  return children;
}

function Loader() { return <div className="loader">Загрузка…</div>; }
function Empty({ title, text, action }) { return <section className="empty"><h2>{title}</h2><p>{text}</p>{action}</section>; }
function Alert({ children }) { return children ? <div className="alert">{children}</div> : null; }

function Home({ ctx }) {
  const [products, setProducts] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ search: '', minPrice: '', maxPrice: '' });

  async function load(nextPage = 1, append = false) {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: nextPage, limit: 9 });
      Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
      const data = await api(`/api/products?${params}`);
      setProducts((old) => append ? [...old, ...data.products] : data.products);
      setHasMore(data.hasMore);
      setPage(data.page);
    } catch (e) { ctx.notify(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(1, false); }, []);

  function submit(e) {
    e.preventDefault();
    load(1, false);
  }

  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">покупка · продажа · модерация · чат</p>
          <h1>VapeMarket</h1>
          <p>Публикуйте вещи, проходите модерацию и общайтесь с покупателями в реальном времени.</p>
        </div>
        {ctx.user && <a className="btn" href="#/product-form">Добавить товар</a>}
      </section>

      <form className="filters" onSubmit={submit}>
        <input placeholder="Поиск" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
        <input type="number" min="0" placeholder="Цена от" value={filters.minPrice} onChange={(e) => setFilters({ ...filters, minPrice: e.target.value })} />
        <input type="number" min="0" placeholder="Цена до" value={filters.maxPrice} onChange={(e) => setFilters({ ...filters, maxPrice: e.target.value })} />
        <button className="btn" disabled={loading}>Искать</button>
      </form>

      {products.length === 0 && !loading ? <Empty title="Товаров пока нет" text="Попробуйте изменить фильтры или добавьте первый товар." /> : null}
      <div className="grid">
        {products.map((p) => <ProductCard key={p.id} product={p} />)}
      </div>
      <div className="center">
        {hasMore && <button className="btn ghost" disabled={loading} onClick={() => load(page + 1, true)}>{loading ? 'Загрузка…' : 'Показать ещё'}</button>}
      </div>
    </>
  );
}

function ProductPrice({ product }) {
  if (product.hasDiscount && product.discountPrice != null) {
    return (
      <span className="pricebox">
        <b className="saleprice">{money(product.discountPrice)}</b>
        <s>{money(product.oldPrice || product.price)}</s>
        {product.discountUntil && <small>до {formatDate(product.discountUntil)}</small>}
      </span>
    );
  }
  return <strong>{money(product.price)}</strong>;
}

function toDateTimeLocal(value) {
  if (!value) return '';
  const date = new Date(`${String(value).replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return '';
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function ProductCard({ product }) {
  return (
    <a className={`card ${Number(product.is_pinned || 0) ? 'pinnedcard' : ''}`} href={`#/product/${product.id}`}>
      {Number(product.is_pinned || 0) ? <span className="pinbadge">Закреп</span> : null}
      <img src={product.cover_url || '/uploads/sample-lamp.svg'} alt={product.title} />
      <div className="cardbody">
        <div className="row between"><ProductPrice product={product} /></div>
        <h3>{product.title}</h3>
        <p>{short(product.description, 110)}</p>
        <span className="muted">Продавец: {product.seller_name}</span>
        {product.shop_id && <span className="shoplinkline">Шоп: {product.shop_name}</span>}
      </div>
    </a>
  );
}

function ProductDetail({ id, ctx }) {
  const [product, setProduct] = useState(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    api(`/api/products/${id}`).then((d) => setProduct(d.product)).catch((e) => ctx.notify(e.message));
  }, [id]);

  async function startChat() {
    if (!ctx.user) return navigate('#/login');
    try {
      const data = await api('/api/chats', {
        method: 'POST',
        body: JSON.stringify({ sellerId: product.user_id, productId: product.id })
      });
      navigate(`#/chats/${data.chat.id}`);
    } catch (e) { ctx.notify(e.message); }
  }

  async function removeProduct() {
    if (!confirm('Удалить товар без восстановления?')) return;
    try {
      await api(`/api/products/${product.id}`, { method: 'DELETE' });
      ctx.notify('Товар удалён');
      navigate('#/');
    } catch (e) { ctx.notify(e.message); }
  }

  if (!product) return <Loader />;
  const imgs = product.images?.length ? product.images : [{ url: '/uploads/sample-lamp.svg' }];
  return (
    <section className="detail">
      <div>
        <img className="detailimg" src={imgs[active]?.url} alt={product.title} />
        <div className="thumbs">
          {imgs.map((img, i) => <button key={img.id || i} className={i === active ? 'active' : ''} onClick={() => setActive(i)}><img src={img.url} alt="" /></button>)}
        </div>
      </div>
      <div className="panel">
        <div className="detailbadges">
          <span className={`status ${product.status}`}>{statusLabel(product.status)}</span>
          {Number(product.is_pinned || 0) ? <span className="pinbadge inline">Закреп</span> : null}
          {(product.isSold || Number(product.is_sold || 0)) ? <span className="status sold">Продан</span> : null}
        </div>
        <h1>{product.title}</h1>
        <h2><ProductPrice product={product} /></h2>
        <p className="preline">{product.description}</p>
        <div className="meta">
          <div><b>Создано</b><span>{formatDate(product.created_at)}</span></div>
          <div><b>Продавец</b><span>{product.seller_name}</span></div>
          <div><b>Email</b><span>{product.seller_email}</span></div>
        </div>
        {product.moderation_reason && <Alert>Причина отказа: {product.moderation_reason}</Alert>}
        {ctx.user?.id !== product.user_id && product.status === 'approved' && <button className="btn wide" onClick={startChat}>Написать продавцу</button>}
        {ctx.user?.id === product.user_id && <a className="btn ghost wide" href={`#/product-form/${product.id}`}>Редактировать</a>}
        {(ctx.user?.id === product.user_id || ctx.user?.role === 'admin') && <button className="btn danger wide" onClick={removeProduct}>Удалить товар</button>}
      </div>
    </section>
  );
}

function AuthPage({ mode, ctx }) {
  const isLogin = mode === 'login';
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const data = await api(isLogin ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      setToken(data.token);
      ctx.setUser(data.user);
      await ctx.refresh();
      navigate('#/profile');
    } catch (e) { setError(e.message); }
  }

  return (
    <section className="auth panel narrow">
      <h1>{isLogin ? 'Вход' : 'Регистрация'}</h1>
      <Alert>{error}</Alert>
      <form onSubmit={submit} className="stack">
        {!isLogin && <input required minLength="2" placeholder="Имя" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input required minLength="8" type="password" placeholder="Пароль" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <button className="btn">{isLogin ? 'Войти' : 'Создать аккаунт'}</button>
      </form>
      <div className="demo">
        <b>Тестовые аккаунты</b>
        <span>admin@example.com / admin12345</span>
        <span>moderator@example.com / moderator12345</span>
        <span>seller@example.com / user12345</span>
      </div>
    </section>
  );
}

function Profile({ ctx }) {
  const [products, setProducts] = useState([]);
  const [chats, setChats] = useState([]);

  async function load() {
    try {
      const [p, c] = await Promise.all([api('/api/me/products'), api('/api/chats')]);
      setProducts(p.products);
      setChats(c.chats);
    } catch (e) { ctx.notify(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function removeProduct(id) {
    if (!confirm('Удалить товар?')) return;
    try {
      await api(`/api/products/${id}`, { method: 'DELETE' });
      setProducts(products.filter((p) => p.id !== id));
      ctx.notify('Товар удалён');
    } catch (e) { ctx.notify(e.message); }
  }


  return (
    <section className="profile">
      <div className="panel usercard">
        <img src={ctx.user.avatarUrl} alt="" />
        <div>
          <h1>{ctx.user.name}</h1>
          <p>{ctx.user.email}</p>
          <span className="tag">{roleLabel(ctx.user.role)}</span>
          <p className="muted">Регистрация: {formatDate(ctx.user.createdAt)}</p>
        </div>
      </div>
      <div className="row between wrap gap">
        <h2>Мои товары</h2>
        <a className="btn" href="#/product-form">Добавить товар</a>
      </div>
      <div className="tablecards">
        {products.map((p) => (
          <article key={p.id} className="listitem">
            <img src={p.cover_url || '/uploads/sample-lamp.svg'} alt="" />
            <div>
              <h3>{p.title}</h3>
              <p>{money(p.price)} · <span className={`status ${p.status}`}>{statusLabel(p.status)}</span></p>
              {p.moderation_reason && <p className="alert soft">{p.moderation_reason}</p>}
            </div>
            <div className="actions">
              <a className="btn ghost small" href={`#/product/${p.id}`}>Открыть</a>
              <a className="btn ghost small" href={`#/product-form/${p.id}`}>Редактировать</a>
              <button className="btn danger small" onClick={() => removeProduct(p.id)}>Удалить</button>
            </div>
          </article>
        ))}
      </div>
      <div className="panel">
        <div className="row between"><h2>Мои чаты</h2><a href="#/chats">Все</a></div>
        {chats.slice(0, 5).map((c) => <a className="chatrow" key={c.id} href={`#/chats/${c.id}`}><img src={c.peer_avatar} alt="" /><div><b>{c.peer_name}</b><span>{short(c.last_body || c.product_title || 'Диалог создан', 60)}</span></div><time>{formatDate(c.last_at || c.updated_at)}</time></a>)}
        {chats.length === 0 && <p className="muted">Диалогов пока нет.</p>}
      </div>
    </section>
  );
}

function ProductWizard({ id, ctx }) {
  const isEdit = Boolean(id);
  const [step, setStep] = useState(isEdit ? 2 : 1);
  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [existingImages, setExistingImages] = useState([]);
  const [form, setForm] = useState({ title: '', description: '', price: '', discountPrice: '', discountUntil: '' });
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isEdit) return;
    api(`/api/products/${id}`).then((d) => {
      setForm({
        title: d.product.title || '',
        description: d.product.description || '',
        price: d.product.price || '',
        discountPrice: d.product.discountPrice || '',
        discountUntil: toDateTimeLocal(d.product.discountUntil)
      });
      setExistingImages(d.product.images || []);
    }).catch((e) => ctx.notify(e.message));
  }, [id]);

  function onFiles(e) {
    const selected = Array.from(e.target.files || []).slice(0, 5);
    setFiles(selected);
    setPreviews(selected.map((file) => URL.createObjectURL(file)));
  }

  function validateCurrent() {
    setError('');
    if (step === 1 && !isEdit && files.length === 0) return setError('Загрузите хотя бы одну фотографию'), false;
    if (step === 1 && files.length > 5) return setError('Можно загрузить до 5 фото'), false;
    if (step === 2 && (!form.title.trim() || !form.description.trim())) return setError('Заполните название и описание'), false;
    if (step === 3 && (Number(form.price) < 0 || form.price === '')) return setError('Укажите корректную цену'), false;
    if (step === 3 && form.discountPrice) {
      if (Number(form.discountPrice) <= 0 || Number(form.discountPrice) >= Number(form.price)) return setError('Скидочная цена должна быть больше 0 и меньше обычной цены'), false;
      if (!form.discountUntil) return setError('Укажите дату и время окончания скидки'), false;
      if (new Date(form.discountUntil).getTime() <= Date.now()) return setError('Окончание скидки должно быть в будущем'), false;
    }
    return true;
  }

  async function submit() {
    if (!validateCurrent()) return;
    const fd = new FormData();
    fd.set('title', form.title);
    fd.set('description', form.description);
    fd.set('price', form.price);
    fd.set('discountPrice', form.discountPrice || '');
    fd.set('discountUntil', form.discountPrice ? form.discountUntil : '');
    files.forEach((f) => fd.append('photos', f));
    try {
      const data = await api(isEdit ? `/api/products/${id}` : '/api/products', {
        method: isEdit ? 'PUT' : 'POST',
        body: fd
      });
      const isPending = data.product?.status === 'pending';
      ctx.notify(isPending ? (isEdit ? 'Товар сохранён и отправлен на модерацию' : 'Товар создан и отправлен на модерацию') : (isEdit ? 'Товар сохранён и опубликован' : 'Товар создан и опубликован'));
      navigate(`#/product/${data.product.id}`);
    } catch (e) { setError(e.message); }
  }

  function clearDiscount() {
    setForm({ ...form, discountPrice: '', discountUntil: '' });
  }

  function next() { if (validateCurrent()) setStep(Math.min(3, step + 1)); }
  function back() { setStep(Math.max(1, step - 1)); }

  return (
    <section className="panel wizard">
      <div className="row between wrap gap"><h1>{isEdit ? 'Редактирование товара' : 'Добавить товар'}</h1><Stepper step={step} /></div>
      <Alert>{error}</Alert>
      {step === 1 && (
        <div className="stack">
          <h2>Шаг 1. Фотографии</h2>
          {isEdit && existingImages.length > 0 && <div><p className="muted">Текущие фото:</p><div className="previews">{existingImages.map((img) => <img key={img.id} src={img.url} alt="" />)}</div></div>}
          <label className="dropzone"><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={onFiles} />Выберите до 5 фото JPG, PNG или WebP</label>
          <div className="previews">{previews.map((src) => <img key={src} src={src} alt="" />)}</div>
        </div>
      )}
      {step === 2 && (
        <div className="stack">
          <h2>Шаг 2. Описание</h2>
          <input required placeholder="Название товара" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <textarea rows="8" required placeholder="Подробное описание" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
      )}
      {step === 3 && (
        <div className="stack">
          <h2>Шаг 3. Цена и скидка</h2>
          <input type="number" min="0" step="1" required placeholder="Цена в рублях" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          <div className="discountbox">
            <div>
              <b>Скидка</b>
              <p className="muted">Продавец может поставить скидочную цену и время окончания акции.</p>
            </div>
            <input type="number" min="0" step="1" placeholder="Цена со скидкой" value={form.discountPrice} onChange={(e) => setForm({ ...form, discountPrice: e.target.value })} />
            <input type="datetime-local" value={form.discountUntil} onChange={(e) => setForm({ ...form, discountUntil: e.target.value })} />
            {(form.discountPrice || form.discountUntil) && <button type="button" className="btn ghost small" onClick={clearDiscount}>Убрать скидку</button>}
          </div>
          <p className="muted">Если модерация отключена админом, товар публикуется сразу. Если включена — уйдет на проверку.</p>
        </div>
      )}
      <div className="wizardactions">
        <button className="btn ghost" disabled={step === 1} onClick={back}>Назад</button>
        {step < 3 ? <button className="btn" onClick={next}>Далее</button> : <button className="btn" onClick={submit}>{isEdit ? 'Сохранить' : 'Создать товар'}</button>}
      </div>
    </section>
  );
}

function Stepper({ step }) {
  return <div className="stepper">{[1, 2, 3].map((n) => <span key={n} className={n <= step ? 'active' : ''}>{n}</span>)}</div>;
}

function Moderation({ ctx }) {
  const [products, setProducts] = useState([]);
  const [status, setStatus] = useState('pending');
  const [reason, setReason] = useState({});

  async function load() {
    try { setProducts((await api(`/api/moderation/products?status=${status}`)).products); }
    catch (e) { ctx.notify(e.message); }
  }
  useEffect(() => { load(); }, [status]);

  async function approve(id) {
    try { await api(`/api/moderation/products/${id}/approve`, { method: 'POST' }); ctx.notify('Товар одобрен'); load(); }
    catch (e) { ctx.notify(e.message); }
  }
  async function reject(id) {
    try {
      await api(`/api/moderation/products/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason: reason[id] || '' }) });
      ctx.notify('Товар отклонён');
      setReason({ ...reason, [id]: '' });
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  return (
    <section>
      <div className="row between wrap gap"><h1>Модерация анкет</h1><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="pending">Ожидают</option><option value="approved">Одобрены</option><option value="rejected">Отклонены</option></select></div>
      {products.length === 0 && <Empty title="Список пуст" text="Нет анкет с выбранным статусом." />}
      <div className="modlist">
        {products.map((p) => <ModerationItem key={p.id} product={p} reason={reason[p.id] || ''} setReason={(v) => setReason({ ...reason, [p.id]: v })} approve={approve} reject={reject} />)}
      </div>
    </section>
  );
}

function ModerationItem({ product, reason, setReason, approve, reject }) {
  const [full, setFull] = useState(null);
  useEffect(() => { api(`/api/products/${product.id}`).then((d) => setFull(d.product)); }, [product.id]);
  const images = full?.images || [];
  return (
    <article className="panel moditem">
      <div className="modphotos">{(images.length ? images : [{ url: product.cover_url }]).map((img, i) => <img key={img.id || i} src={img.url} alt="" />)}</div>
      <div>
        <div className="row between wrap"><h2>{product.title}</h2><strong>{money(product.price)}</strong></div>
        <p className="muted">Продавец {product.seller_name} · {formatDate(product.created_at)}</p>
        <p className="preline">{full?.description || product.description}</p>
        <span className={`status ${product.status}`}>{statusLabel(product.status)}</span>
        {product.status === 'pending' && <div className="moderationActions"><button className="btn" onClick={() => approve(product.id)}>Одобрить</button><textarea rows="3" placeholder="Причина отказа обязательна" value={reason} onChange={(e) => setReason(e.target.value)} /><button className="btn danger" onClick={() => reject(product.id)}>Отклонить</button></div>}
      </div>
    </article>
  );
}

function Chats({ id, ctx }) {
  const [chats, setChats] = useState([]);
  const [selected, setSelected] = useState(id ? Number(id) : null);
  const [messages, setMessages] = useState([]);
  const [body, setBody] = useState('');
  const socketRef = useRef(null);
  const endRef = useRef(null);

  async function loadChats() {
    const data = await api('/api/chats');
    setChats(data.chats);
    if (!selected && data.chats[0]) setSelected(data.chats[0].id);
  }
  useEffect(() => { loadChats().catch((e) => ctx.notify(e.message)); }, []);
  useEffect(() => { if (id) setSelected(Number(id)); }, [id]);

  useEffect(() => {
    if (!selected) return;
    api(`/api/chats/${selected}/messages`).then((d) => {
      setMessages(d.messages);
      ctx.setCounters((c) => ({ ...c, unreadMessages: Math.max(0, c.unreadMessages - (chats.find((x) => x.id === selected)?.unread_count || 0)) }));
      loadChats();
    }).catch((e) => ctx.notify(e.message));
    const socket = connectSocket();
    socketRef.current = socket;
    socket?.emit('chat:join', { chatId: selected });
    const onNew = (message) => {
      if (Number(message.chatId) === Number(selected)) {
        setMessages((old) => old.some((m) => m.id === message.id) ? old : [...old, message]);
        api(`/api/chats/${selected}/read`, { method: 'PATCH' }).catch(() => {});
      }
      loadChats().catch(() => {});
    };
    const onDeleted = (message) => setMessages((old) => old.map((m) => m.id === message.id ? message : m));
    socket?.on('message:new', onNew);
    socket?.on('message:deleted', onDeleted);
    return () => {
      socket?.emit('chat:leave', { chatId: selected });
      socket?.off('message:new', onNew);
      socket?.off('message:deleted', onDeleted);
    };
  }, [selected]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  async function send(e) {
    e.preventDefault();
    const text = body.trim();
    if (!text || !selected) return;
    setBody('');
    try {
      const data = await api(`/api/chats/${selected}/messages`, { method: 'POST', body: JSON.stringify({ body: text }) });
      setMessages((old) => old.some((m) => m.id === data.message.id) ? old : [...old, data.message]);
      loadChats();
    } catch (e) { ctx.notify(e.message); setBody(text); }
  }

  const active = chats.find((c) => c.id === selected);
  return (
    <section className="chatpage">
      <aside className="panel chatlist">
        <h2>Диалоги</h2>
        {chats.map((c) => <button key={c.id} className={`chatrow ${selected === c.id ? 'active' : ''}`} onClick={() => { setSelected(c.id); navigate(`#/chats/${c.id}`); }}><img src={c.peer_avatar} /><div><b>{c.peer_name}</b><span>{short(c.last_body || c.product_title || 'Диалог создан', 55)}</span></div>{c.unread_count > 0 && <em>{c.unread_count}</em>}</button>)}
        {chats.length === 0 && <p className="muted">Пока нет диалогов. Откройте товар и нажмите «Написать продавцу».</p>}
      </aside>
      <div className="panel chatbox">
        {active ? (
          <>
            <div className="chathead"><img src={active.peer_avatar} /><div><h2>{active.peer_name}</h2><p>{active.product_title || 'Личный чат'}</p></div></div>
            <div className="messages">
              {messages.map((m) => <div key={m.id} className={`bubble ${m.senderId === ctx.user.id ? 'mine' : ''} ${m.isDeleted ? 'deleted' : ''}`}><span>{m.body}</span><time>{formatDate(m.createdAt)}</time></div>)}
              <div ref={endRef} />
            </div>
            <form className="send" onSubmit={send}><input value={body} maxLength="2000" onChange={(e) => setBody(e.target.value)} placeholder="Напишите сообщение…" /><button className="btn">Отправить</button></form>
          </>
        ) : <Empty title="Выберите чат" text="Список диалогов появится после первого сообщения." />}
      </div>
    </section>
  );
}

function accountLabel(user) {
  return `@${user?.login || String(user?.email || '').split('@')[0] || 'user'}`;
}

const PROFILE_OPTIONS = [
  {
    id: 'pin',
    title: 'Товар в закрепе',
    description: 'Ваш товар поднимается выше обычных объявлений и получает больше внимания от покупателей.'
  },
  {
    id: 'shop',
    title: 'Открыть шоп',
    description: 'Если вы продаете поды, жидкости и другие товары на постоянной основе, мы откроем для вас отдельный шоп на VapeMarket. Вы получите настраиваемый магазин, публикацию товаров без стандартной модерации и дополнительные возможности по договоренности. Запрещенные вещества и другие серьезные нарушения приводят к удалению шопа без возврата оплаты. Для подключения нужно подтвердить аккаунт через поддержку.'
  }
];

function AuthPageV2({ mode, ctx }) {
  const isLogin = mode === 'login';
  const [form, setForm] = useState({ login: '', password: '', country: 'russia' });
  const [error, setError] = useState('');
  const [showPass, setShowPass] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const payload = isLogin
        ? { login: form.login, password: form.password }
        : { login: form.login, password: form.password, name: form.login, country: form.country };
      const data = await api(isLogin ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      setToken(data.token);
      ctx.setUser(data.user);
      await ctx.refresh();
      navigate('#/profile');
    } catch (e) {
      setError(e.message);
    }
  }

  const COUNTRIES = [
    { value: 'russia', label: '🇷🇺 Россия' },
    { value: 'kazakhstan', label: '🇰🇿 Казахстан' },
  ];

  return (
    <div className="authwrap">
      <div className="authcard">
        <div className="authcard__logo">
          <img src="/logo.svg" alt="VapeMarket" width="40" height="40" />
          <span>Vape<span>Market</span></span>
        </div>

        <div className="authtabs">
          <a className={`authtab ${isLogin ? 'active' : ''}`} href="#/login">Вход</a>
          <a className={`authtab ${!isLogin ? 'active' : ''}`} href="#/register">Регистрация</a>
        </div>

        {error && <div className="autherror">{error}</div>}

        <form onSubmit={submit} className="authfields">

          <div className="authfield">
            <label className="authfield__label">Логин</label>
            <div className="authfield__wrap">
              <svg className="authfield__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              <input
                required
                minLength="3"
                maxLength="24"
                placeholder="Ваш логин"
                value={form.login}
                onChange={(e) => setForm({ ...form, login: e.target.value })}
                autoComplete={isLogin ? 'username' : 'new-username'}
              />
            </div>
          </div>

          <div className="authfield">
            <label className="authfield__label">Пароль</label>
            <div className="authfield__wrap">
              <svg className="authfield__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              <input
                required
                minLength="8"
                type={showPass ? 'text' : 'password'}
                placeholder="Минимум 8 символов"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
              />
              <button type="button" className="authfield__eye" onClick={() => setShowPass(v => !v)} aria-label={showPass ? 'Скрыть пароль' : 'Показать пароль'}>
                {showPass
                  ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                  : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                }
              </button>
            </div>
          </div>

          {!isLogin && (
            <div className="authfield">
              <label className="authfield__label">Страна</label>
              <div className="authcountry">
                {COUNTRIES.map(c => (
                  <button
                    key={c.value}
                    type="button"
                    className={`authcountry__btn ${form.country === c.value ? 'active' : ''}`}
                    onClick={() => setForm({ ...form, country: c.value })}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button className="authsubmit" type="submit">
            {isLogin ? 'Войти' : 'Создать аккаунт'}
          </button>
        </form>

        <div className="authdemo">
          <span className="authdemo__label">Тестовые аккаунты</span>
          <div className="authdemo__list">
            <span><b>admin</b> / admin12345</span>
            <span><b>moderator</b> / moderator12345</span>
            <span><b>seller</b> / user12345</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductDetailV2({ id, ctx }) {
  const [product, setProduct] = useState(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    api(`/api/products/${id}`).then((d) => setProduct(d.product)).catch((e) => ctx.notify(e.message));
  }, [id]);

  async function startChat() {
    if (!ctx.user) return navigate('#/login');
    try {
      const data = await api('/api/chats', {
        method: 'POST',
        body: JSON.stringify({ sellerId: product.user_id, productId: product.id })
      });
      navigate(`#/chats/${data.chat.id}`);
    } catch (e) {
      ctx.notify(e.message);
    }
  }

  async function removeProduct() {
    if (!confirm('Удалить товар без восстановления?')) return;
    try {
      await api(`/api/products/${product.id}`, { method: 'DELETE' });
      ctx.notify('Товар удален');
      navigate('#/');
    } catch (e) {
      ctx.notify(e.message);
    }
  }

  if (!product) return <Loader />;
  const imgs = product.images?.length ? product.images : [{ url: '/uploads/sample-lamp.svg' }];

  return (
    <section className="detail detailv2">
      <div>
        <img className="detailimg" src={imgs[active]?.url} alt={product.title} />
        <div className="thumbs">
          {imgs.map((img, i) => (
            <button key={img.id || i} type="button" className={i === active ? 'active' : ''} onClick={() => setActive(i)}>
              <img src={img.url} alt="" />
            </button>
          ))}
        </div>
      </div>
      <div className="panel detailpanel">
        <div className="detailbadges">
          <span className={`status ${product.status}`}>{statusLabel(product.status)}</span>
          {Number(product.is_pinned || 0) ? <span className="pinbadge inline">Закреп</span> : null}
          {(product.isSold || Number(product.is_sold || 0)) ? <span className="status sold">Продан</span> : null}
        </div>
        <h1>{product.title}</h1>
        <h2><ProductPrice product={product} /></h2>
        <div className="detailmetaCompact">
          <span>Продавец: {product.seller_name}</span>
          {product.shop_id && <a href={`#/shops/${product.shop_id}`}>Шоп: {product.shop_name}</a>}
          <span>{formatDate(product.created_at)}</span>
        </div>
        <p className="preline detailtext">{product.description}</p>
        {product.moderation_reason && <Alert>Причина отказа: {product.moderation_reason}</Alert>}
        <div className="detailactions">
          {ctx.user?.id !== product.user_id && product.status === 'approved' && <button className="btn wide" onClick={startChat}>Написать продавцу</button>}
          {ctx.user?.id === product.user_id && <a className="btn ghost wide" href={`#/product-form/${product.id}`}>Редактировать</a>}
          {(ctx.user?.id === product.user_id || ctx.user?.role === 'admin') && <button className="btn danger wide" onClick={removeProduct}>Удалить товар</button>}
        </div>
      </div>
    </section>
  );
}

function ProfileV2({ ctx }) {
  const [products, setProducts] = useState([]);
  const [chats, setChats] = useState([]);
  const [tab, setTab] = useState('products');
  const [menuOpen, setMenuOpen] = useState(false);
  const [busyOption, setBusyOption] = useState('');
  const menuRef = useRef(null);

  async function load() {
    try {
      const [p, c] = await Promise.all([api('/api/me/products'), api('/api/chats')]);
      setProducts(p.products);
      setChats(c.chats);
    } catch (e) {
      ctx.notify(e.message);
    }
  }

  useEffect(() => { load(); }, []);
  useEffect(() => {
    function handlePointer(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    }
    function handleEscape(event) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  async function removeProduct(id) {
    if (!confirm('Удалить товар?')) return;
    try {
      await api(`/api/products/${id}`, { method: 'DELETE' });
      setProducts((items) => items.filter((p) => p.id !== id));
      ctx.notify('Товар удален');
    } catch (e) {
      ctx.notify(e.message);
    }
  }

  async function togglePin(product) {
    try {
      const action = Number(product.is_pinned || 0) ? 'unpin' : 'pin';
      await api(`/api/products/${product.id}/${action}`, { method: 'POST' });
      await Promise.all([load(), ctx.refresh()]);
      ctx.notify(action === 'pin' ? 'Товар закреплен' : 'Закреп снят');
    } catch (e) {
      ctx.notify(e.message);
    }
  }

  async function toggleSold(product) {
    try {
      const action = product.isSold || Number(product.is_sold || 0) ? 'unsold' : 'sold';
      await api(`/api/products/${product.id}/${action}`, { method: 'POST' });
      await Promise.all([load(), ctx.refresh()]);
      ctx.notify(action === 'sold' ? 'Товар отмечен проданным и скрыт с витрины' : 'Товар снова доступен на витрине');
    } catch (e) {
      ctx.notify(e.message);
    }
  }

  async function contactManager(option) {
    setBusyOption(option.id);
    try {
      const data = await api('/api/support/options', {
        method: 'POST',
        body: JSON.stringify({ option: option.id })
      });
      setMenuOpen(false);
      ctx.notify(`Чат по опции «${option.title}» открыт`);
      navigate(`#/chats/${data.chat.id}`);
    } catch (e) {
      ctx.notify(e.message);
    } finally {
      setBusyOption('');
    }
  }

  return (
    <section className="profile profilev2">
      <div className="panel usercard profileheader" ref={menuRef}>
        <img src={ctx.user.avatarUrl} alt="" />
        <div className="profileidentity">
          <h1>{ctx.user.name}</h1>
          <p>{accountLabel(ctx.user)}</p>
          <div className="profilechips">
            <span className="tag">{roleLabel(ctx.user.role)}</span>
            <span className="status">Закрепы {ctx.user.pinUsed || 0}/{ctx.user.pinSlots || 0}</span>
            {ctx.user.warningCount > 0 && <span className="status">Варны {ctx.user.warningCount}/3</span>}
            <span className="muted">С нами с {formatDate(ctx.user.createdAt)}</span>
          </div>
        </div>
        <div className="profileactions">
          <a className="btn small" href="#/product-form">Добавить товар</a>
          {ctx.user.role === 'shop' && <a className="btn ghost small" href="#/shop-settings">Настройка шопа</a>}
          <button type="button" className="btn ghost small" onClick={() => setMenuOpen((open) => !open)}>Опции</button>
        </div>
        {menuOpen && (
          <div className="optionsmenu">
            <div className="optionshead">
              <b>Дополнительные опции</b>
              <span>Выберите услугу, и мы сразу откроем чат с менеджером.</span>
            </div>
            {PROFILE_OPTIONS.map((option) => (
              <div key={option.id} className="optionitem">
                <div>
                  <h3>{option.title}</h3>
                  <p>{option.description}</p>
                </div>
                <button
                  type="button"
                  className="btn small"
                  disabled={busyOption === option.id}
                  onClick={() => contactManager(option)}
                >
                  {busyOption === option.id ? 'Открываем чат...' : 'Написать менеджеру'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="tabs">
        <button type="button" className={`tabbtn ${tab === 'products' ? 'active' : ''}`} onClick={() => setTab('products')}>Мои товары</button>
        <button type="button" className={`tabbtn ${tab === 'chats' ? 'active' : ''}`} onClick={() => setTab('chats')}>Чаты</button>
        {ctx.user.role === 'shop' && <button type="button" className={`tabbtn ${tab === 'shop' ? 'active' : ''}`} onClick={() => setTab('shop')}>Настройка шопа</button>}
        <button type="button" className={`tabbtn ${tab === 'account' ? 'active' : ''}`} onClick={() => setTab('account')}>Профиль</button>
      </div>

      {tab === 'products' && (
        <div className="tablecards">
          {products.map((p) => (
            <article key={p.id} className="listitem">
              <img src={p.cover_url || '/uploads/sample-lamp.svg'} alt="" />
              <div>
                <h3>{p.title}</h3>
                <p><ProductPrice product={p} /> · <span className={`status ${p.status}`}>{statusLabel(p.status)}</span> {(p.isSold || Number(p.is_sold || 0)) ? <span className="status sold">Продан</span> : null} {Number(p.is_pinned || 0) ? <span className="pinbadge inline">Закреп</span> : null}</p>
                {p.shop_id && <p className="muted">Шоп: {p.shop_name}</p>}
                {p.moderation_reason && <p className="alert soft">{p.moderation_reason}</p>}
              </div>
              <div className="actions">
                <a className="btn ghost small" href={`#/product/${p.id}`}>Открыть</a>
                <button className="btn ghost small" disabled={p.status !== 'approved' || p.isSold || Number(p.is_sold || 0)} onClick={() => togglePin(p)}>{Number(p.is_pinned || 0) ? 'Открепить' : 'Закрепить'}</button>
                <button className="btn ghost small" disabled={p.status !== 'approved'} onClick={() => toggleSold(p)}>{(p.isSold || Number(p.is_sold || 0)) ? 'Вернуть в продажу' : 'Продан'}</button>
                <a className="btn ghost small" href={`#/product-form/${p.id}`}>Редактировать</a>
                <button className="btn danger small" onClick={() => removeProduct(p.id)}>Удалить</button>
              </div>
            </article>
          ))}
          {products.length === 0 && <Empty title="Пока пусто" text="Ваши товары появятся здесь." />}
        </div>
      )}

      {tab === 'chats' && (
        <div className="panel">
          <div className="row between wrap gap"><h2>Мои чаты</h2><a href="#/chats">Открыть все</a></div>
          <div className="tablecards">
            {chats.map((c) => (
              <a className="chatrow" key={c.id} href={`#/chats/${c.id}`}>
                <img src={c.peer_avatar} alt="" />
                <div>
                  <b>{c.peer_name}</b>
                  <span>{short(c.last_body || c.product_title || 'Диалог создан', 60)}</span>
                </div>
                <time>{formatDate(c.last_at || c.updated_at)}</time>
              </a>
            ))}
            {chats.length === 0 && <p className="muted">Диалогов пока нет.</p>}
          </div>
        </div>
      )}


      {tab === 'shop' && ctx.user.role === 'shop' && <ShopSettings ctx={ctx} embedded />}

      {tab === 'account' && (
        <div className="panel accountgrid">
          <div><b>Имя</b><span>{ctx.user.name}</span></div>
          <div><b>Логин</b><span>{accountLabel(ctx.user)}</span></div>
          <div><b>Роль</b><span>{roleLabel(ctx.user.role)}</span></div>
          <div><b>Закрепы</b><span>{ctx.user.pinUsed || 0}/{ctx.user.pinSlots || 0}</span></div>
          <div><b>Варны</b><span>{ctx.user.warningCount}/3</span></div>
          <div><b>Дата регистрации</b><span>{formatDate(ctx.user.createdAt)}</span></div>
        </div>
      )}
    </section>
  );
}

function ChatsV2({ id, ctx }) {
  const [chats, setChats] = useState([]);
  const [selected, setSelected] = useState(id ? Number(id) : null);
  const [messages, setMessages] = useState([]);
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const socketRef = useRef(null);
  const endRef = useRef(null);
  const fileRef = useRef(null);

  async function loadChats() {
    const data = await api('/api/chats');
    setChats(data.chats);
    if (!selected && data.chats[0]) setSelected(data.chats[0].id);
  }

  useEffect(() => { loadChats().catch((e) => ctx.notify(e.message)); }, []);
  useEffect(() => { if (id) setSelected(Number(id)); }, [id]);
  useEffect(() => () => { if (photoPreview) URL.revokeObjectURL(photoPreview); }, [photoPreview]);

  useEffect(() => {
    if (!selected) return;
    api(`/api/chats/${selected}/messages`).then((d) => {
      setMessages(d.messages);
      ctx.setCounters((c) => ({ ...c, unreadMessages: Math.max(0, c.unreadMessages - (chats.find((x) => x.id === selected)?.unread_count || 0)) }));
      loadChats();
    }).catch((e) => ctx.notify(e.message));

    const socket = connectSocket();
    socketRef.current = socket;
    socket?.emit('chat:join', { chatId: selected });
    const onNew = (message) => {
      if (Number(message.chatId) === Number(selected)) {
        setMessages((old) => old.some((m) => m.id === message.id) ? old : [...old, message]);
        api(`/api/chats/${selected}/read`, { method: 'PATCH' }).catch(() => {});
      }
      loadChats().catch(() => {});
    };
    const onDeleted = (message) => setMessages((old) => old.map((m) => m.id === message.id ? message : m));
    socket?.on('message:new', onNew);
    socket?.on('message:deleted', onDeleted);
    return () => {
      socket?.emit('chat:leave', { chatId: selected });
      socket?.off('message:new', onNew);
      socket?.off('message:deleted', onDeleted);
    };
  }, [selected]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  function clearPhoto() {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setPhoto(null);
    setPhotoPreview('');
    if (fileRef.current) fileRef.current.value = '';
  }

  function onPhotoChange(e) {
    const file = e.target.files?.[0] || null;
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    if (!file) {
      setPhoto(null);
      setPhotoPreview('');
      return;
    }
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  }

  async function send(e) {
    e.preventDefault();
    if (!selected) return;

    const text = body.trim();
    const currentPhoto = photo;
    const currentPreview = photoPreview;
    if (!text && !currentPhoto) return;

    setBody('');
    setPhoto(null);
    setPhotoPreview('');
    if (fileRef.current) fileRef.current.value = '';

    try {
      let options;
      if (currentPhoto) {
        const fd = new FormData();
        if (text) fd.set('body', text);
        fd.append('photo', currentPhoto);
        options = { method: 'POST', body: fd };
      } else {
        options = { method: 'POST', body: JSON.stringify({ body: text }) };
      }

      const data = await api(`/api/chats/${selected}/messages`, options);
      setMessages((old) => old.some((m) => m.id === data.message.id) ? old : [...old, data.message]);
      loadChats();
      if (currentPreview) URL.revokeObjectURL(currentPreview);
    } catch (e) {
      setBody(text);
      setPhoto(currentPhoto);
      setPhotoPreview(currentPreview);
      ctx.notify(e.message);
    }
  }

  const active = chats.find((c) => c.id === selected);
  return (
    <section className="chatpage chatpagev2">
      <aside className="panel chatlist">
        <h2>Диалоги</h2>
        {chats.map((c) => (
          <button key={c.id} className={`chatrow ${selected === c.id ? 'active' : ''}`} onClick={() => { setSelected(c.id); navigate(`#/chats/${c.id}`); }}>
            <img src={c.peer_avatar} alt="" />
            <div>
              <b>{c.peer_name}</b>
              <span>{short(c.last_body || c.product_title || 'Диалог создан', 55)}</span>
            </div>
            {c.unread_count > 0 && <em>{c.unread_count}</em>}
          </button>
        ))}
        {chats.length === 0 && <p className="muted">Пока нет диалогов. Откройте товар и напишите продавцу.</p>}
      </aside>
      <div className="panel chatbox">
        {active ? (
          <>
            <div className="chathead">
              <img src={active.peer_avatar} alt="" />
              <div>
                <h2>{active.peer_name}</h2>
                <p>{active.product_title || 'Личный чат'}</p>
              </div>
            </div>
            <div className="messages">
              {messages.map((m) => (
                <div key={m.id} className={`bubble ${m.senderId === ctx.user.id ? 'mine' : ''} ${m.isDeleted ? 'deleted' : ''}`}>
                  {m.imageUrl && <img className="bubbleimage" src={m.imageUrl} alt="" />}
                  {String(m.body || '').trim() && <span>{m.body}</span>}
                  <time>{formatDate(m.createdAt)}</time>
                </div>
              ))}
              <div ref={endRef} />
            </div>
            {photoPreview && (
              <div className="chatpreview">
                <img src={photoPreview} alt="" />
                <button type="button" className="btn ghost small" onClick={clearPhoto}>Убрать</button>
              </div>
            )}
            <form className="send sendv2" onSubmit={send}>
              <label className="attachbtn">
                Фото
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={onPhotoChange} />
              </label>
              <input value={body} maxLength="2000" onChange={(e) => setBody(e.target.value)} placeholder="Напишите сообщение..." />
              <button className="btn">Отправить</button>
            </form>
          </>
        ) : <Empty title="Выберите чат" text="Список диалогов появится после первого сообщения." />}
      </div>
    </section>
  );
}


function ShopsPage({ ctx }) {
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api('/api/shops')
      .then((data) => setShops(data.shops || []))
      .catch((e) => ctx.notify(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Loader />;
  return (
    <section className="shopsPage">
      <section className="hero shopHeroTop">
        <div>
          <p className="eyebrow">магазины площадки</p>
          <h1>Шопы</h1>
          <p>Отдельные витрины продавцов: фото, название, описание и товары внутри шопа.</p>
        </div>
        {ctx.user?.role === 'shop' && <a className="btn" href="#/shop-settings">Настройка шопа</a>}
      </section>
      {shops.length === 0 ? <Empty title="Шопов пока нет" text="Администратор может выдать роль «Шоп», после этого продавец создаст магазин." /> : null}
      <div className="shopgrid">
        {shops.map((shop) => (
          <a className="shopcard" href={`#/shops/${shop.id}`} key={shop.id}>
            <img src={shop.logoUrl || '/uploads/default-user.svg'} alt={shop.name} />
            <div>
              <h3>{shop.name}</h3>
              <p>{short(shop.description, 120)}</p>
              <span className="muted">Товаров: {shop.productCount}</span>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}

function ShopDetail({ id, ctx }) {
  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api(`/api/shops/${id}`)
      .then((data) => {
        setShop(data.shop);
        setProducts(data.products || []);
      })
      .catch((e) => ctx.notify(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <Loader />;
  if (!shop) return <Empty title="Шоп не найден" text="Возможно, магазин отключен или удален." />;

  return (
    <section className="shopDetail">
      <div className="panel shophero">
        <img src={shop.logoUrl || '/uploads/default-user.svg'} alt={shop.name} />
        <div>
          <p className="eyebrow">шоп</p>
          <h1>{shop.name}</h1>
          <p>{shop.description}</p>
          {shop.contactText && <p className="shopcontact">{shop.contactText}</p>}
          <div className="profilechips">
            <span className="status">Товаров {shop.productCount}</span>
            <span className="muted">Владелец @{shop.ownerLogin}</span>
          </div>
        </div>
      </div>
      <div className="row between wrap gap sectionhead">
        <h2>Товары шопа</h2>
        <a className="btn ghost small" href="#/shops">Все шопы</a>
      </div>
      {products.length === 0 ? <Empty title="Товаров пока нет" text="После одобрения модерацией товары появятся здесь." /> : null}
      <div className="grid">
        {products.map((p) => <ProductCard key={p.id} product={p} />)}
      </div>
    </section>
  );
}

function ShopSettings({ ctx, embedded = false }) {
  const [shop, setShop] = useState(null);
  const [form, setForm] = useState({ name: '', description: '', contactText: '' });
  const [logo, setLogo] = useState(null);
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    try {
      const data = await api('/api/my/shop');
      const current = data.shop || null;
      setShop(current);
      if (current) {
        setForm({ name: current.name || '', description: current.description || '', contactText: current.contactText || '' });
        setPreview(current.logoUrl || '');
      }
    } catch (e) {
      ctx.notify(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);
  useEffect(() => () => { if (logo && preview?.startsWith('blob:')) URL.revokeObjectURL(preview); }, [logo, preview]);

  function onLogo(e) {
    const file = e.target.files?.[0] || null;
    if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
    setLogo(file);
    if (file) setPreview(URL.createObjectURL(file));
    else setPreview(shop?.logoUrl || '');
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const fd = new FormData();
      fd.set('name', form.name);
      fd.set('description', form.description);
      fd.set('contactText', form.contactText);
      if (logo) fd.append('logo', logo);
      const data = await api('/api/my/shop', { method: shop ? 'PUT' : 'POST', body: fd });
      setShop(data.shop);
      setPreview(data.shop.logoUrl || '');
      setLogo(null);
      ctx.notify(shop ? 'Шоп обновлен' : 'Шоп создан');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loader />;
  return (
    <section className={embedded ? 'panel shopsettings embedded' : 'panel shopsettings'}>
      <div className="row between wrap gap">
        <div>
          <p className="eyebrow">роль шоп</p>
          <h1>Настройка шопа</h1>
          <p className="muted">На один аккаунт можно создать только один шоп. Все ваши товары будут привязаны к нему.</p>
        </div>
        <div className="actions">
          {shop && <a className="btn small" href="#/product-form">Добавить товар</a>}
          {shop && <a className="btn ghost small" href={`#/shops/${shop.id}`}>Открыть шоп</a>}
        </div>
      </div>
      <Alert>{error}</Alert>
      <form className="shopform" onSubmit={submit}>
        <div className="shoplogoedit">
          <img src={preview || '/uploads/default-user.svg'} alt="" />
          <label className="dropzone smallDrop">
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={onLogo} />
            Фото шопа
          </label>
        </div>
        <div className="stack">
          <input required maxLength="80" placeholder="Название шопа" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <textarea required rows="6" maxLength="2000" placeholder="Описание шопа" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <textarea rows="4" maxLength="1000" placeholder="Контакты, условия, график работы" value={form.contactText} onChange={(e) => setForm({ ...form, contactText: e.target.value })} />
          <button className="btn" disabled={saving}>{saving ? 'Сохраняем...' : shop ? 'Сохранить настройки' : 'Создать шоп'}</button>
        </div>
      </form>
    </section>
  );
}

function AdminPanel({ ctx }) {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [settings, setSettings] = useState({ moderationEnabled: true });
  const [pinEdits, setPinEdits] = useState({});

  async function load() {
    try {
      const [s, u, m, st] = await Promise.all([api('/api/admin/stats'), api('/api/admin/users'), api('/api/admin/messages'), api('/api/admin/settings')]);
      setStats(s);
      setUsers(u.users);
      setPinEdits(Object.fromEntries((u.users || []).map((user) => [user.id, user.pinSlots || 0])));
      setMessages(m.messages);
      setSettings(st.settings || { moderationEnabled: true });
    } catch (e) { ctx.notify(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function setRole(id, role) {
    try {
      await api(`/api/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
      ctx.notify('Роль обновлена');
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  async function setPinSlots(user) {
    const pinSlots = Number(pinEdits[user.id] ?? user.pinSlots ?? 0);
    try {
      await api(`/api/admin/users/${user.id}/pin-slots`, {
        method: 'PATCH',
        body: JSON.stringify({ pinSlots })
      });
      ctx.notify('Количество закрепов обновлено');
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  async function toggleModeration() {
    try {
      const next = !settings.moderationEnabled;
      const data = await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ moderationEnabled: next })
      });
      setSettings(data.settings);
      ctx.notify(next ? 'Проверка модерации включена' : 'Проверка модерации отключена');
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  async function issueWarning(user) {
    const reason = prompt(`\u041f\u0440\u0438\u0447\u0438\u043d\u0430 \u043f\u0440\u0435\u0434\u0443\u043f\u0440\u0435\u0436\u0434\u0435\u043d\u0438\u044f \u0434\u043b\u044f ${user.name}:`, '\u041d\u0430\u0440\u0443\u0448\u0435\u043d\u0438\u0435 \u043f\u0440\u0430\u0432\u0438\u043b \u043f\u043b\u043e\u0449\u0430\u0434\u043a\u0438');
    if (reason === null) return;
    try {
      const data = await api(`/api/admin/users/${user.id}/warn`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
      ctx.notify(data.autoBanned ? '\u0412\u044b\u0434\u0430\u043d 3-\u0439 \u0432\u0430\u0440\u043d: \u0430\u043a\u043a\u0430\u0443\u043d\u0442 \u0430\u0432\u0442\u043e\u043c\u0430\u0442\u0438\u0447\u0435\u0441\u043a\u0438 \u0437\u0430\u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u0430\u043d' : '\u041f\u0440\u0435\u0434\u0443\u043f\u0440\u0435\u0436\u0434\u0435\u043d\u0438\u0435 \u0432\u044b\u0434\u0430\u043d\u043e');
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  async function resetWarnings(user) {
    if (!confirm(`\u0421\u0431\u0440\u043e\u0441\u0438\u0442\u044c \u0432\u0430\u0440\u043d\u044b \u0434\u043b\u044f ${user.name}?`)) return;
    try {
      await api(`/api/admin/users/${user.id}/warnings/reset`, { method: 'POST' });
      ctx.notify('\u0412\u0430\u0440\u043d\u044b \u0441\u0431\u0440\u043e\u0448\u0435\u043d\u044b');
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  async function toggleBan(user) {
    try {
      if (user.isBanned) {
        if (!confirm(`\u0420\u0430\u0437\u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u0430\u0442\u044c ${user.name}?`)) return;
        await api(`/api/admin/users/${user.id}/ban`, {
          method: 'PATCH',
          body: JSON.stringify({ banned: false })
        });
        ctx.notify('\u0410\u043a\u043a\u0430\u0443\u043d\u0442 \u0440\u0430\u0437\u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u0430\u043d');
      } else {
        const reason = prompt(`\u041f\u0440\u0438\u0447\u0438\u043d\u0430 \u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u043a\u0438 \u0434\u043b\u044f ${user.name}:`, '\u041d\u0430\u0440\u0443\u0448\u0435\u043d\u0438\u0435 \u043f\u0440\u0430\u0432\u0438\u043b \u043f\u043b\u043e\u0449\u0430\u0434\u043a\u0438');
        if (reason === null) return;
        await api(`/api/admin/users/${user.id}/ban`, {
          method: 'PATCH',
          body: JSON.stringify({ banned: true, reason })
        });
        ctx.notify('\u0410\u043a\u043a\u0430\u0443\u043d\u0442 \u0437\u0430\u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u0430\u043d');
      }
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  async function deleteMessage(id) {
    if (!confirm('\u0423\u0434\u0430\u043b\u0438\u0442\u044c \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435?')) return;
    try {
      await api(`/api/admin/messages/${id}`, { method: 'DELETE' });
      ctx.notify('\u0421\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435 \u0443\u0434\u0430\u043b\u0435\u043d\u043e');
      load();
    } catch (e) { ctx.notify(e.message); }
  }

  return (
    <section>
      <h1>{'\u041f\u0430\u043d\u0435\u043b\u044c \u0430\u0434\u043c\u0438\u043d\u0438\u0441\u0442\u0440\u0430\u0442\u043e\u0440\u0430'}</h1>
      {stats && <div className="stats">{Object.entries(stats).map(([k, v]) => <div key={k} className="stat"><b>{v}</b><span>{statLabel(k)}</span></div>)}</div>}
      <div className="panel adminsettings">
        <div>
          <h2>Настройки сайта</h2>
          <p className="muted">Проверка модерации: {settings.moderationEnabled ? 'включена' : 'отключена'}</p>
        </div>
        <button className={`btn small ${settings.moderationEnabled ? 'danger' : 'ghost'}`} onClick={toggleModeration}>
          {settings.moderationEnabled ? 'Убрать проверку модерации' : 'Включить проверку модерации'}
        </button>
      </div>
      <div className="panel">
        <h2>{'\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u0438, \u0432\u0430\u0440\u043d\u044b \u0438 \u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u043a\u0438'}</h2>
        <div className="admintable">
          {users.map((u) => (
            <div key={u.id} className="adminrow adminuserrow">
              <img src={u.avatarUrl} alt="" />
              <div className="adminidentity">
                <b>{u.name}</b>
                <span>{accountLabel(u)} · {u.email}</span>
                <div className="adminchips">
                  <span className={`status ${u.isBanned ? 'rejected' : 'approved'}`}>{u.isBanned ? '\u0417\u0430\u0431\u043b\u043e\u043a\u0438\u0440\u043e\u0432\u0430\u043d' : '\u0410\u043a\u0442\u0438\u0432\u0435\u043d'}</span>
                  <span className="status">{`\u0412\u0430\u0440\u043d\u044b ${u.warningCount}/3`}</span>
                  <span className="status">Закрепы {u.pinUsed || 0}/{u.pinSlots || 0}</span>
                  <span className="muted">{formatDate(u.createdAt)}</span>
                </div>
                {u.banReason && <p className="adminreason">{u.banReason}</p>}
              </div>
              <div className="admincontrols">
                <select value={u.role} onChange={(e) => setRole(u.id, e.target.value)}>
                  <option value="user">{'\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c'}</option>
                  <option value="moderator">{'\u041c\u043e\u0434\u0435\u0440\u0430\u0442\u043e\u0440'}</option>
                  <option value="shop">Шоп</option>
                  <option value="admin">{'\u0410\u0434\u043c\u0438\u043d\u0438\u0441\u0442\u0440\u0430\u0442\u043e\u0440'}</option>
                </select>
                <div className="pincontrol">
                  <label>Закрепы</label>
                  <input
                    type="number"
                    min="0"
                    max="999"
                    value={pinEdits[u.id] ?? 0}
                    onChange={(e) => setPinEdits((old) => ({ ...old, [u.id]: e.target.value }))}
                  />
                  <button className="btn ghost small" onClick={() => setPinSlots(u)}>Выдать</button>
                </div>
                <div className="actions">
                  <button className="btn ghost small" disabled={u.id === ctx.user.id} onClick={() => issueWarning(u)}>{'+ \u0412\u0430\u0440\u043d'}</button>
                  <button className="btn ghost small" onClick={() => resetWarnings(u)}>{'\u0421\u0431\u0440\u043e\u0441\u0438\u0442\u044c'}</button>
                  <button className={`btn small ${u.isBanned ? 'ghost' : 'danger'}`} disabled={u.id === ctx.user.id} onClick={() => toggleBan(u)}>
                    {u.isBanned ? '\u0420\u0430\u0437\u0431\u0430\u043d' : '\u0411\u0430\u043d'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="panel">
        <h2>{'\u041f\u043e\u0441\u043b\u0435\u0434\u043d\u0438\u0435 \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u044f'}</h2>
        <div className="admintable">
          {messages.map((m) => <div key={m.id} className="messagerow"><div><b>{m.sender_name}</b><span>{m.sender_email} · {'\u0447\u0430\u0442'} #{m.chat_id} · {m.product_title || '\u0431\u0435\u0437 \u0442\u043e\u0432\u0430\u0440\u0430'}</span><p>{m.is_deleted ? '\u0421\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435 \u0443\u0434\u0430\u043b\u0435\u043d\u043e \u0430\u0434\u043c\u0438\u043d\u0438\u0441\u0442\u0440\u0430\u0442\u043e\u0440\u043e\u043c' : m.body}</p></div><span>{formatDate(m.created_at)}</span><button className="btn danger small" disabled={m.is_deleted} onClick={() => deleteMessage(m.id)}>{'\u0423\u0434\u0430\u043b\u0438\u0442\u044c'}</button></div>)}
          {messages.length === 0 && <p className="muted">{'\u0421\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0439 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442.'}</p>}
        </div>
      </div>
      <p className="muted">Через админку можно менять роли, выдавать закрепы, назначать роль «Шоп», выдавать до 3 предупреждений и блокировать аккаунты при нарушениях.</p>
    </section>
  );
}

function statusLabel(s) { return ({ pending: '\u041d\u0430 \u043c\u043e\u0434\u0435\u0440\u0430\u0446\u0438\u0438', approved: '\u041e\u0434\u043e\u0431\u0440\u0435\u043d', rejected: '\u041e\u0442\u043a\u043b\u043e\u043d\u0435\u043d', sold: 'Продан' }[s] || s); }
function roleLabel(r) { return ({ user: '\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c', moderator: '\u041c\u043e\u0434\u0435\u0440\u0430\u0442\u043e\u0440', shop: 'Шоп', admin: '\u0410\u0434\u043c\u0438\u043d\u0438\u0441\u0442\u0440\u0430\u0442\u043e\u0440' }[r] || r); }
function statLabel(k) { return ({ users: '\u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u0435\u0439', banned: '\u0432 \u0431\u0430\u043d\u0435', products: '\u0442\u043e\u0432\u0430\u0440\u043e\u0432', pending: '\u043d\u0430 \u043c\u043e\u0434\u0435\u0440\u0430\u0446\u0438\u0438', approved: '\u043e\u0434\u043e\u0431\u0440\u0435\u043d\u043e', rejected: '\u043e\u0442\u043a\u043b\u043e\u043d\u0435\u043d\u043e', shops: 'шопов', pinned: 'закрепов', messages: '\u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0439' }[k] || k); }

createRoot(document.getElementById('root')).render(<App />);
