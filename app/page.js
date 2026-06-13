'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

const cornerLabels = ['sol üst', 'sağ üst', 'sağ alt', 'sol alt'];

function downloadText(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function getCanvasClickPoint(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = (event.clientX - rect.left) * scaleX;
  const y = (event.clientY - rect.top) * scaleY;
  return { x, y, nx: x / canvas.width, ny: y / canvas.height };
}

export default function Page() {
  const canvasRef = useRef(null);
  const imageRef = useRef(null);
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [fileName, setFileName] = useState('facade');
  const [points, setPoints] = useState([]);
  const [widthMeters, setWidthMeters] = useState(18);
  const [heightMeters, setHeightMeters] = useState(8);
  const [detailLevel, setDetailLevel] = useState('historic');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [result, setResult] = useState(null);
  const [tab, setTab] = useState('image');

  const canAnalyze = imageDataUrl && points.length === 4 && Number(widthMeters) > 0 && Number(heightMeters) > 0;

  const status = useMemo(() => {
    if (!imageDataUrl) return 'Görsel bekleniyor';
    if (points.length < 4) return `${points.length}/4 cephe köşesi seçildi`;
    if (!result) return 'Analize hazır';
    return 'DXF hazır';
  }, [imageDataUrl, points.length, result]);

  useEffect(() => {
    drawCanvas();
  }, [imageDataUrl, points]);

  function drawCanvas() {
    const canvas = canvasRef.current;
    if (!canvas || !imageRef.current) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(imageRef.current, 0, 0, canvas.width, canvas.height);

    if (points.length > 0) {
      ctx.save();
      ctx.lineWidth = Math.max(2, canvas.width / 450);
      ctx.strokeStyle = 'rgba(125,211,252,.95)';
      ctx.fillStyle = 'rgba(125,211,252,.12)';
      ctx.beginPath();
      points.forEach((p, i) => {
        const x = p.x * canvas.width;
        const y = p.y * canvas.height;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (points.length === 4) ctx.closePath();
      ctx.fill();
      ctx.stroke();

      points.forEach((p, i) => {
        const x = p.x * canvas.width;
        const y = p.y * canvas.height;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(6, canvas.width / 130), 0, Math.PI * 2);
        ctx.fillStyle = '#7dd3fc';
        ctx.fill();
        ctx.strokeStyle = '#07111c';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = '#021018';
        ctx.font = `700 ${Math.max(11, canvas.width / 80)}px system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x, y);
      });
      ctx.restore();
    }
  }

  async function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setWarning('');
    setResult(null);
    setPoints([]);
    setFileName(file.name.replace(/\.[^.]+$/, '') || 'facade');

    const img = new Image();
    img.onload = () => {
      const max = 1600;
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale);
      const h = Math.round(img.naturalHeight * scale);
      const canvas = canvasRef.current;
      const offscreen = document.createElement('canvas');
      offscreen.width = w;
      offscreen.height = h;
      const octx = offscreen.getContext('2d');
      octx.drawImage(img, 0, 0, w, h);
      const compressed = offscreen.toDataURL('image/jpeg', 0.88);

      imageRef.current = new Image();
      imageRef.current.onload = () => {
        canvas.width = w;
        canvas.height = h;
        setImageDataUrl(compressed);
        setTab('image');
      };
      imageRef.current.src = compressed;
    };
    img.onerror = () => setError('Görsel okunamadı. JPG/PNG deneyin.');
    img.src = URL.createObjectURL(file);
  }

  function handleCanvasClick(e) {
    if (!imageDataUrl || points.length >= 4) return;
    const p = getCanvasClickPoint(canvasRef.current, e);
    setPoints(prev => [...prev, { x: Number(p.nx.toFixed(4)), y: Number(p.ny.toFixed(4)) }]);
  }

  async function analyzeFacade() {
    setError('');
    setWarning('');
    setLoading(true);
    setResult(null);
    setTab('preview');
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl,
          corners: points,
          widthMeters: Number(widthMeters),
          heightMeters: Number(heightMeters),
          detailLevel
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Analiz başarısız oldu.');
      setResult(json);
      if (json.warning) setWarning(json.warning);
    } catch (err) {
      setError(err.message || 'Analiz sırasında hata oluştu.');
      setTab('image');
    } finally {
      setLoading(false);
    }
  }

  function resetCorners() {
    setPoints([]);
    setResult(null);
    setWarning('');
    setError('');
    setTab('image');
  }

  return (
    <main className="app">
      <section className="hero">
        <div className="hero-card">
          <h1>Facade AI → DXF</h1>
          <p className="lead">
            Cephe fotoğrafını yükle, cephe köşelerini seç, gerçek ölçüyü gir. Sistem yapay zekâ ile
            cephe konturu, pencere/kapı boşlukları, kat çizgileri, kolonlar ve temel bezeme çizgilerini
            layerlı DXF çizimine dönüştürür.
          </p>
          <div className="badges">
            <span className="badge">AI semantic facade detection</span>
            <span className="badge">Editable DXF</span>
            <span className="badge">AutoCAD / Rhino base drawing</span>
            <span className="badge">Perspective-aware workflow</span>
          </div>
        </div>
        <div className="status-card">
          <div className="status-row"><span className="status-label">Durum</span><span className="status-value">{status}</span></div>
          <div className="status-row"><span className="status-label">Çıktı</span><span className="status-value">DXF + SVG önizleme</span></div>
          <div className="status-row"><span className="status-label">Ölçek</span><span className="status-value">{widthMeters} m × {heightMeters} m</span></div>
        </div>
      </section>

      <section className="grid">
        <aside className="panel controls">
          <div className="section">
            <h2 className="section-title"><span className="step">1</span> Görsel yükle</h2>
            <p className="help">Önden çekilmiş, cepheyi mümkün olduğunca net gösteren fotoğraf seç. Ağaç/insan/araba varsa AI bunları görmezden gelmeye çalışır.</p>
            <div className="drop"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFile} /></div>
          </div>

          <div className="section">
            <h2 className="section-title"><span className="step">2</span> Cephe köşeleri</h2>
            <p className="help">Görsel üzerinde sırayla tıkla: sol üst → sağ üst → sağ alt → sol alt. Bu seçim AI’a cephenin ana düzlemini anlatır.</p>
            <button className="ghost" onClick={resetCorners} disabled={!imageDataUrl}>Köşeleri sıfırla</button>
            <div className="point-list">
              {cornerLabels.map((label, i) => (
                <div className="point-item" key={label}>
                  <span>{i + 1}. {label}</span>
                  <span>{points[i] ? `${points[i].x.toFixed(2)}, ${points[i].y.toFixed(2)}` : 'bekliyor'}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="section">
            <h2 className="section-title"><span className="step">3</span> Gerçek ölçü</h2>
            <p className="help">Şimdilik cephe genişliği/yüksekliği giriliyor. Daha sonra tek referans çizgisiyle otomatik ölçek hesaplama eklenebilir.</p>
            <div className="row">
              <div><label>Cephe genişliği / m</label><input type="number" min="0.1" step="0.1" value={widthMeters} onChange={e => setWidthMeters(e.target.value)} /></div>
              <div><label>Cephe yüksekliği / m</label><input type="number" min="0.1" step="0.1" value={heightMeters} onChange={e => setHeightMeters(e.target.value)} /></div>
            </div>
          </div>

          <div className="section">
            <h2 className="section-title"><span className="step">4</span> Algılama modu</h2>
            <select value={detailLevel} onChange={e => setDetailLevel(e.target.value)}>
              <option value="clean">Temiz / modern cephe</option>
              <option value="detailed">Detaylı cephe</option>
              <option value="historic">Tarihi / bezemeli cephe</option>
            </select>
          </div>

          <div className="action-stack">
            <button className="primary" onClick={analyzeFacade} disabled={!canAnalyze || loading}>{loading ? 'AI analiz ediyor...' : 'Cepheyi algıla ve DXF üret'}</button>
            <button className="secondary" onClick={() => result?.dxf && downloadText(`${fileName || 'facade'}-ai.dxf`, result.dxf, 'application/dxf')} disabled={!result?.dxf}>DXF indir</button>
            <button className="ghost" onClick={() => result?.svg && downloadText(`${fileName || 'facade'}-preview.svg`, result.svg, 'image/svg+xml')} disabled={!result?.svg}>SVG önizleme indir</button>
          </div>

          {error && <div className="message error">{error}</div>}
          {warning && <div className="message warn">{warning}</div>}
          {result && !warning && <div className="message ok">Çizim üretildi. AutoCAD/Rhino içinde DXF olarak açıp layerları temizleyebilirsin.</div>}
        </aside>

        <section className="panel workspace">
          <div className="tabs">
            <button className={`tab ${tab === 'image' ? 'active' : ''}`} onClick={() => setTab('image')}>Görsel / köşe seçimi</button>
            <button className={`tab ${tab === 'preview' ? 'active' : ''}`} onClick={() => setTab('preview')}>CAD önizleme</button>
            <button className={`tab ${tab === 'json' ? 'active' : ''}`} onClick={() => setTab('json')} disabled={!result?.data}>AI JSON</button>
          </div>

          {tab === 'image' && (
            <div className="canvas-wrap">
              {!imageDataUrl && <div className="empty">Cephe görselini yükledikten sonra burada köşe seçimi yapacaksın.</div>}
              <canvas ref={canvasRef} onClick={handleCanvasClick} style={{ display: imageDataUrl ? 'block' : 'none' }} />
            </div>
          )}

          {tab === 'preview' && (
            <div className="canvas-wrap">
              {loading && <div className="empty">AI cephe elemanlarını ayırıyor. Bu işlem görsele göre 30-60 saniye sürebilir.</div>}
              {!loading && !result?.svg && <div className="empty">Henüz CAD önizleme yok. Köşeleri seçip analiz başlat.</div>}
              {!loading && result?.svg && <div className="preview-svg" dangerouslySetInnerHTML={{ __html: result.svg }} />}
            </div>
          )}

          {tab === 'json' && (
            <div className="code">{result?.data ? JSON.stringify(result.data, null, 2) : 'Henüz sonuç yok.'}</div>
          )}
        </section>
      </section>
    </main>
  );
}
