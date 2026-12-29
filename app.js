/* =========================================================
   高校数学 学び直しアプリ：メインプログラム（ステップ1＋ステップ2）
   - 画面の切り替え（トップ画面 ⇔ 単元ページ）
   - 教材データ（JSON）の読み込みと安全な表示
   - 4択クイズと学習ステータスの自動・手動保存
   - トップ画面の簡易フィルター＆バックアップ（書き出し・復元・初期化）
   ========================================================= */

(function () {
  'use strict';

  // --- 1. アプリ全体で使う決まった値（定数） ---
  const STORAGE_KEY = 'math_relearn_v1';
  const STORAGE_VERSION = 1;

  // 単元ごとの学習ステータス（3つのうち常にどれか1つ）
  // ※「未着手」はブラウザの保存領域（localStorage）にデータ未登録の状態として扱います
  const STATUS = {
    NOT_STARTED: 'not_started',
    REVIEW: 'review',
    COMPLETED: 'completed'
  };

  const STATUS_LABELS = {
    [STATUS.NOT_STARTED]: '未着手',
    [STATUS.REVIEW]: 'あとで復習',
    [STATUS.COMPLETED]: '完了'
  };

  // トップ画面の簡易フィルター種別
  const FILTER = {
    ALL: 'all',
    REVIEW: 'review',
    COMPLETED: 'completed'
  };

  // --- 2. アプリが覚えておく現在の状態 ---
  const state = {
    unitsData: null,         // data/units.json の中身
    progress: createEmptyProgress(), // ブラウザに保存する学習記録
    activeFilter: FILTER.ALL, // トップ画面で選択中のフィルター
    backupFeedback: null,    // バックアップ操作の結果・エラー表示用
    routeToken: 0,           // 非同期読み込み中に別画面へ移った際の古い描画を防ぐ連番
    bannerMessages: new Set(), // 画面上部のお知らせバーに出すメッセージ一覧
    toastTimerId: null       // 画面下の通知を自動で消すためのタイマー
  };

  // 画面の主なパーツ（HTML内の目印）を取得
  const appRoot = document.getElementById('app-root');
  const systemBanner = document.getElementById('system-banner');
  const toastEl = document.getElementById('toast');

  // --- 3. 学習記録（localStorage）の読み書きと安全対策 ---

  /** 初期状態の学習記録データを作ります */
  function createEmptyProgress() {
    return {
      version: STORAGE_VERSION,
      units: {}
    };
  }

  /** 画面上部のお知らせバーにメッセージを追加表示します（無言で失敗させない対策） */
  function showBannerNotice(message) {
    if (!systemBanner || !message) return;
    if (state.bannerMessages.has(message)) return;
    state.bannerMessages.add(message);

    systemBanner.textContent = '';
    state.bannerMessages.forEach((msg) => {
      const p = document.createElement('p');
      p.textContent = msg;
      systemBanner.appendChild(p);
    });
    systemBanner.hidden = false;
  }

  /** 画面下に一時的なお知らせ（トースト）を表示します */
  function showToast(message) {
    if (!toastEl || !message) return;
    toastEl.textContent = message;
    toastEl.hidden = false;

    if (state.toastTimerId !== null) {
      window.clearTimeout(state.toastTimerId);
    }
    state.toastTimerId = window.setTimeout(() => {
      toastEl.hidden = true;
      state.toastTimerId = null;
    }, 3200);
  }

  /** ブラウザの保存領域から学習記録を安全に読み込みます */
  function loadProgress() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (_err) {
      // プライバシー設定などで保存領域が使えない場合でもアプリを止めずに続けます
      state.progress = createEmptyProgress();
      showBannerNotice(
        'お使いのブラウザ設定により学習記録の保存領域へアクセスできませんでした。学習は続けられますが、画面を閉じると記録は消えます。'
      );
      return;
    }

    // まだ1回も保存されていない場合は初期状態（全単元：未着手）
    if (raw === null) {
      state.progress = createEmptyProgress();
      return;
    }

    // 保存された文字（JSON）をデータへ戻す際に、破損していないか検証します
    try {
      const parsed = JSON.parse(raw);
      const isValidObject =
        parsed !== null &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        parsed.version === STORAGE_VERSION &&
        parsed.units !== null &&
        typeof parsed.units === 'object' &&
        !Array.isArray(parsed.units);

      if (!isValidObject) {
        throw new Error('保存データの形式が正しくありません');
      }

      // 許可されたステータス（review / completed）だけを取り込みます
      const cleanUnits = {};
      Object.keys(parsed.units).forEach((unitId) => {
        const entry = parsed.units[unitId];
        if (
          entry &&
          typeof entry === 'object' &&
          (entry.status === STATUS.REVIEW || entry.status === STATUS.COMPLETED)
        ) {
          cleanUnits[unitId] = {
            status: entry.status,
            updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : ''
          };
        }
      });

      state.progress = {
        version: STORAGE_VERSION,
        units: cleanUnits
      };
    } catch (_err) {
      // データ破損時は画面を真っ白にせず、安全に初期状態へ戻して画面に知らせます
      state.progress = createEmptyProgress();
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
      } catch (_saveErr) {
        // 書き込みも失敗した場合は下の案内と合わせてメモリ上で続行します
      }
      showBannerNotice(
        '保存されていた学習記録に破損が見つかったため、画面エラーを防ぐため初期状態へ安全に戻しました。'
      );
    }
  }

  /** 現在の学習記録をブラウザへ保存します */
  function saveProgress() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
      return true;
    } catch (_err) {
      showBannerNotice(
        '学習記録をブラウザに保存できませんでした（容量不足やシークレットモードなどの可能性があります）。画面上の学習はそのまま続けられます。'
      );
      return false;
    }
  }

  /** 指定した単元の現在のステータスを取得します（未登録なら「未着手」） */
  function getUnitStatus(unitId) {
    const entry = state.progress.units[unitId];
    if (!entry) return STATUS.NOT_STARTED;
    if (entry.status === STATUS.REVIEW || entry.status === STATUS.COMPLETED) {
      return entry.status;
    }
    return STATUS.NOT_STARTED;
  }

  /** 指定した単元のステータスを更新して即座に保存します */
  function setUnitStatus(unitId, newStatus) {
    if (newStatus === STATUS.NOT_STARTED) {
      delete state.progress.units[unitId];
    } else if (newStatus === STATUS.REVIEW || newStatus === STATUS.COMPLETED) {
      state.progress.units[unitId] = {
        status: newStatus,
        updatedAt: new Date().toISOString()
      };
    } else {
      return false;
    }
    return saveProgress();
  }

  // --- 3-B. ステップ2：バックアップ（書き出し・形式チェック付き復元・初期化） ---

  /** 読み込んだバックアップJSONがこのアプリの正しい形式か厳密にチェックします */
  function validateBackupPayload(parsed) {
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        reason: 'バックアップデータの形式が正しくありません（オブジェクト形式ではありません）。'
      };
    }

    if (parsed.version !== STORAGE_VERSION) {
      return {
        ok: false,
        reason: 'このアプリに対応していないバージョン、または関係のないJSONファイルです（version: 1 が必要です）。'
      };
    }

    // data/units.json のように units が配列のファイルを選んだ場合もここで確実に防ぎます
    if (parsed.units === null || typeof parsed.units !== 'object' || Array.isArray(parsed.units)) {
      return {
        ok: false,
        reason: '学習記録データ（units）の形式が正しくありません。教材用のJSONファイルなど別のファイルを選んでいないか確認してください。'
      };
    }

    const cleanUnits = {};
    let completedCount = 0;
    let reviewCount = 0;

    const unitIds = Object.keys(parsed.units);
    for (let i = 0; i < unitIds.length; i += 1) {
      const unitId = unitIds[i];
      const entry = parsed.units[unitId];

      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
        return {
          ok: false,
          reason: '単元「' + unitId + '」の記録データに破損が見つかりました。'
        };
      }

      if (entry.status !== STATUS.REVIEW && entry.status !== STATUS.COMPLETED) {
        return {
          ok: false,
          reason: '単元「' + unitId + '」に想定外のステータスが含まれています。'
        };
      }

      if (entry.status === STATUS.COMPLETED) completedCount += 1;
      if (entry.status === STATUS.REVIEW) reviewCount += 1;

      cleanUnits[unitId] = {
        status: entry.status,
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : ''
      };
    }

    return {
      ok: true,
      progress: {
        version: STORAGE_VERSION,
        units: cleanUnits
      },
      stats: {
        completedCount,
        reviewCount
      }
    };
  }

  /** ファイルの中身を文字として安全に読み込みます */
  function readFileAsText(file) {
    if (typeof file.text === 'function') {
      return file.text();
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました'));
      reader.readAsText(file, 'utf-8');
    });
  }

  /** 現在の学習記録をJSONファイルとしてパソコン／スマホへ書き出します */
  function exportProgressBackup() {
    try {
      const now = new Date();
      const y = String(now.getFullYear());
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      const filename = 'math-relearn-backup-' + y + m + d + '.json';

      const payload = {
        version: STORAGE_VERSION,
        exportedAt: now.toISOString(),
        units: state.progress.units
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      state.backupFeedback = {
        type: 'success',
        message: 'バックアップファイル（' + filename + '）を書き出しました。'
      };
      renderTopPage();
      showToast('学習記録をJSONファイルとして書き出しました。');
    } catch (_err) {
      state.backupFeedback = {
        type: 'error',
        message: 'バックアップファイルの書き出しに失敗しました。別のブラウザでお試しください。'
      };
      renderTopPage();
      showToast('バックアップの書き出しに失敗しました。');
    }
  }

  /** 選択されたバックアップJSONを検証し、確認ダイアログのうえで復元します */
  async function importProgressBackupFromFile(file) {
    if (!file) return;

    // 1MBを超える極端に大きなファイルは別ファイルとみなして弾きます
    if (file.size > 1024 * 1024) {
      state.backupFeedback = {
        type: 'error',
        message: 'ファイルサイズが大きすぎるため読み込みを中止しました。現在の学習記録はそのまま守られています。'
      };
      renderTopPage();
      showToast('バックアップの形式エラーのため復元を中止しました。');
      return;
    }

    let text = '';
    try {
      text = await readFileAsText(file);
    } catch (_err) {
      state.backupFeedback = {
        type: 'error',
        message: 'ファイルを読み込めませんでした。現在の学習記録はそのまま守られています。'
      };
      renderTopPage();
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (_err) {
      state.backupFeedback = {
        type: 'error',
        message: '正しいJSONファイルではありません（ファイルが破損しているか、別の形式です）。現在の学習記録はそのまま守られています。'
      };
      renderTopPage();
      showToast('壊れたファイルまたはJSON以外のため復元を中止しました。');
      return;
    }

    const validation = validateBackupPayload(parsed);
    if (!validation.ok) {
      state.backupFeedback = {
        type: 'error',
        message: validation.reason + ' 現在の学習記録はそのまま守られています。'
      };
      renderTopPage();
      showToast('対象外のファイルのため復元を中止しました。');
      return;
    }

    // 上書き前に必ず確認ダイアログを出します
    const confirmMsg =
      '現在の学習記録を上書きして、選択したバックアップを復元しますか？\n' +
      '（復元内容：完了 ' +
      validation.stats.completedCount +
      '件 ／ あとで復習 ' +
      validation.stats.reviewCount +
      '件）\n\n※この操作は取り消せません。';

    if (!window.confirm(confirmMsg)) {
      state.backupFeedback = null;
      renderTopPage();
      return;
    }

    state.progress = validation.progress;
    const saved = saveProgress();
    if (saved) {
      state.backupFeedback = {
        type: 'success',
        message:
          'バックアップから学習記録を復元しました（完了 ' +
          validation.stats.completedCount +
          '件 ／ あとで復習 ' +
          validation.stats.reviewCount +
          '件）。'
      };
      renderTopPage();
      showToast('バックアップから学習記録を復元しました！');
    } else {
      state.backupFeedback = {
        type: 'error',
        message:
          'バックアップを読み込みましたが、ブラウザの保存領域への書き込みに失敗しました（画面を閉じると復元内容が消える可能性があります）。'
      };
      renderTopPage();
      showToast('復元結果のブラウザ保存に失敗しました。');
    }
  }

  /** 確認ダイアログを出したうえで学習記録をすべて初期化します */
  function resetAllProgress() {
    const confirmMsg =
      '保存されているすべての学習記録を初期化（すべて「未着手」に戻す）しますか？\n\n' +
      '※この操作は取り消せません。必要な場合は先に「学習記録を書き出す」で保存してください。';

    if (!window.confirm(confirmMsg)) return;

    state.progress = createEmptyProgress();
    const saved = saveProgress();
    if (saved) {
      state.backupFeedback = {
        type: 'success',
        message: '学習記録を初期化しました（すべての単元を「未着手」に戻しました）。'
      };
      renderTopPage();
      showToast('学習記録を初期化しました。');
    } else {
      state.backupFeedback = {
        type: 'error',
        message:
          '画面上の記録は初期状態にしましたが、ブラウザの保存領域への書き込みに失敗しました（再読み込みすると元の記録に戻る可能性があります）。'
      };
      renderTopPage();
      showToast('初期化結果のブラウザ保存に失敗しました。');
    }
  }

  // --- 4. 数式描画（KaTeX）と共通パーツの作成 ---

  /**
   * 画面に載せた文章の中の数式（$...$ と $$...$$）を KaTeX で清書します。
   * ネット切断等で KaTeX が読み込めていない場合でも、エラーで止めず元の文字のまま表示します。
   */
  function renderMathSafely(targetElement) {
    if (!targetElement) return;

    if (typeof window.renderMathInElement !== 'function') {
      showBannerNotice(
        '数式を清書する機能（KaTeX）を読み込めなかったため、元の文字のまま表示しています（オフライン環境でも学習や記録は使えます）。'
      );
      return;
    }

    try {
      // 独立行の $$...$$ を文中の $...$ より先に指定するのが正しく描画するコツです
      window.renderMathInElement(targetElement, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false }
        ],
        throwOnError: false
      });
    } catch (_err) {
      showBannerNotice(
        '一部の数式の清書で問題が起きたため、元の文字のまま表示しています。'
      );
    }
  }

  /** 文字だけを安全に入れたHTML要素を作ります（不等号 < や > がタグと誤認されないように textContent を使用） */
  function createTextEl(tagName, text, className) {
    const el = document.createElement(tagName);
    if (className) el.className = className;
    el.textContent = text == null ? '' : String(text);
    return el;
  }

  /** ステータスバッジ（未着手・あとで復習・完了）を作ります */
  function createStatusBadge(status) {
    const label = STATUS_LABELS[status] || STATUS_LABELS[STATUS.NOT_STARTED];
    return createTextEl('span', label, 'badge badge--status-' + status);
  }

  /**
   * 将来の単元（二次関数や図形など）でJSONに任意の image 項目が追加されたときに
   * 画像を表示するための受け皿です。image が無ければ何も作らず無視します。
   * 対応形式: "images/sample.png" または { src: "...", alt: "...", caption: "..." }
   */
  function createOptionalImageBlock(imageData) {
    if (!imageData) return null;

    let src = '';
    let alt = '解説の図';
    let caption = '';

    if (typeof imageData === 'string') {
      src = imageData.trim();
    } else if (typeof imageData === 'object' && typeof imageData.src === 'string') {
      src = imageData.src.trim();
      if (typeof imageData.alt === 'string' && imageData.alt.trim()) {
        alt = imageData.alt.trim();
      }
      if (typeof imageData.caption === 'string' && imageData.caption.trim()) {
        caption = imageData.caption.trim();
      }
    }

    if (!src) return null;

    const figure = document.createElement('figure');
    figure.className = 'unit-figure';

    const img = document.createElement('img');
    img.className = 'unit-figure__img';
    img.src = src;
    img.alt = alt;
    img.loading = 'lazy';
    // 万が一画像ファイルが見つからない場合でもレイアウトが崩れないように隠します
    img.addEventListener('error', () => {
      figure.hidden = true;
    });
    figure.appendChild(img);

    if (caption) {
      figure.appendChild(createTextEl('figcaption', caption, 'unit-figure__caption'));
    }

    return figure;
  }

  // --- 5. データ読み込み（JSON）とエラー画面 ---

  /** JSONファイルを読み込み、404や構文エラーを区別して返します */
  async function fetchJsonSafely(relativePath) {
    let response;
    try {
      response = await window.fetch(relativePath, { cache: 'no-cache' });
    } catch (networkErr) {
      const error = new Error('通信またはファイル読み込みに失敗しました');
      error.code = window.location.protocol === 'file:' ? 'FILE_PROTOCOL' : 'NETWORK_ERROR';
      error.detail = networkErr && networkErr.message ? networkErr.message : relativePath;
      throw error;
    }

    if (!response.ok) {
      const error = new Error('ファイルが見つかりませんでした（HTTP ' + response.status + '）');
      error.code = 'HTTP_ERROR';
      error.detail = relativePath + '（ステータス: ' + response.status + '）';
      throw error;
    }

    try {
      return await response.json();
    } catch (parseErr) {
      const error = new Error('教材データ（JSON）の書式に誤りがあります');
      error.code = 'JSON_SYNTAX_ERROR';
      error.detail = relativePath + '（' + (parseErr && parseErr.message ? parseErr.message : '構文エラー') + '）';
      throw error;
    }
  }

  /** index.html を直接ダブルクリック（file://）で開いたときの日本語案内画面を出します */
  function renderFileProtocolGuide() {
    appRoot.textContent = '';

    const card = document.createElement('section');
    card.className = 'error-card';

    card.appendChild(
      createTextEl('h1', 'ファイルを直接開いているため教材を読み込めません', 'error-card__title')
    );
    card.appendChild(
      createTextEl(
        'p',
        'ブラウザの安全装置により、index.html を直接ダブルクリック（file://）して開くと、フォルダ内の教材データ（JSON）の読み込みがブロックされます。',
        'content-paragraph'
      )
    );
    card.appendChild(
      createTextEl(
        'p',
        '以下の手順のように「簡易サーバー」経由で開くと正常に動作します（詳しい手順はフォルダ内の README.md をご覧ください）。',
        'content-paragraph'
      )
    );

    const steps = document.createElement('ol');
    steps.className = 'error-card__steps';
    [
      'このプロジェクトフォルダでターミナル（または PowerShell）を開きます。',
      '「py -m http.server 8000」（または「python -m http.server 8000」）と入力して Enter を押します。',
      'ブラウザのアドレス欄に「http://localhost:8000」と入力して開きます。'
    ].forEach((stepText) => {
      steps.appendChild(createTextEl('li', stepText));
    });
    card.appendChild(steps);

    card.appendChild(
      createTextEl(
        'p',
        '※毎回同じ番号（8000）で開くことで、保存した学習記録が消えずに引き継がれます。',
        'sub-block__note'
      )
    );

    appRoot.appendChild(card);
  }

  /** 404やJSON構文エラーなど、データ読み込み失敗時の日本語エラー画面を出します */
  function renderLoadError(title, description, detail, showHomeButton) {
    appRoot.textContent = '';

    const card = document.createElement('section');
    card.className = 'error-card';

    card.appendChild(createTextEl('h1', title, 'error-card__title'));
    card.appendChild(createTextEl('p', description, 'content-paragraph'));

    if (detail) {
      card.appendChild(createTextEl('p', '詳細：' + detail, 'error-card__detail'));
    }

    if (showHomeButton) {
      const btn = createTextEl('button', 'トップ画面（単元一覧）へ戻る', 'action-btn action-btn--primary');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        navigateToTop();
      });
      card.appendChild(btn);
    }

    appRoot.appendChild(card);
  }

  // --- 6. ハッシュURL（#unit/1-1）の画面遷移管理 ---

  /** 現在のURLのハッシュ部分（#以降）から開く画面を判定します */
  function parseRouteFromHash() {
    const hash = window.location.hash || '';
    if (!hash || hash === '#' || hash === '#/') {
      return { page: 'top' };
    }
    const match = hash.match(/^#unit\/(.+)$/);
    if (match) {
      try {
        return { page: 'unit', unitId: decodeURIComponent(match[1]) };
      } catch (_err) {
        return { page: 'invalid' };
      }
    }
    return { page: 'invalid' };
  }

  /** トップ画面へ移動します */
  function navigateToTop(replaceHistory) {
    if (replaceHistory && window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState(null, '', '#');
      } catch (_err) {
        window.location.hash = '';
        return;
      }
      handleRoute();
      return;
    }

    if (window.location.hash === '' || window.location.hash === '#') {
      handleRoute();
    } else {
      window.location.hash = '';
    }
  }

  /** 指定した単元ページへ移動します */
  function navigateToUnit(unitId) {
    const targetHash = '#unit/' + encodeURIComponent(unitId);
    if (window.location.hash === targetHash) {
      handleRoute();
    } else {
      window.location.hash = targetHash;
    }
  }

  /** 現在のハッシュに合わせてトップ画面または単元ページを描画します */
  async function handleRoute() {
    if (!state.unitsData) return;

    // 遷移のたびに連番を更新し、読み込み中の古い遷移結果で画面が上書きされないようにします
    const currentToken = ++state.routeToken;

    // 画面切り替え時は必ずページの先頭へスクロールを戻します
    window.scrollTo(0, 0);

    const route = parseRouteFromHash();

    if (route.page === 'top') {
      renderTopPage();
      return;
    }

    if (route.page === 'unit') {
      const units = Array.isArray(state.unitsData.units) ? state.unitsData.units : [];
      const targetUnit = units.find((u) => u && u.id === route.unitId);

      // 存在しない単元IDや準備中（coming_soon）のURLが開かれた場合は安全にトップへ戻します
      if (!targetUnit || targetUnit.status !== 'ready') {
        showToast('指定された単元は現在準備中か見つかりませんでした。トップ画面へ戻ります。');
        navigateToTop(true);
        return;
      }

      // 単元ページへ移動するときにトップ画面の古いバックアップ結果メッセージを消しておきます
      state.backupFeedback = null;
      await renderUnitPage(targetUnit, currentToken);
      return;
    }

    // 想定外のハッシュURLも安全にトップへ戻します
    navigateToTop(true);
  }

  // --- 7. トップ画面（単元一覧と進捗）の描画 ---

  function renderTopPage() {
    appRoot.textContent = '';

    const phases = Array.isArray(state.unitsData.phases) ? state.unitsData.phases : [];
    const units = Array.isArray(state.unitsData.units) ? state.unitsData.units : [];

    // 進捗カウントは units.json に実在する公開中（ready）単元だけを対象にします（分母超過・0除算を防止）
    const readyUnits = units.filter((u) => u && u.status === 'ready');
    const totalReady = readyUnits.length;
    const completedCount = readyUnits.filter(
      (u) => getUnitStatus(u.id) === STATUS.COMPLETED
    ).length;
    const reviewCount = readyUnits.filter(
      (u) => getUnitStatus(u.id) === STATUS.REVIEW
    ).length;
    const progressPercent = totalReady === 0 ? 0 : Math.round((completedCount / totalReady) * 100);

    // 全体進捗カード
    const progressCard = document.createElement('section');
    progressCard.className = 'card progress-card';

    const progressHeader = document.createElement('div');
    progressHeader.className = 'progress-card__header';
    progressHeader.appendChild(createTextEl('h1', '全体の学習進捗', 'progress-card__title'));
    progressHeader.appendChild(
      createTextEl('span', completedCount + ' / ' + totalReady + ' 単元完了（' + progressPercent + '%）', 'progress-card__count')
    );
    progressCard.appendChild(progressHeader);

    const bar = document.createElement('div');
    bar.className = 'progress-bar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(totalReady));
    bar.setAttribute('aria-valuenow', String(completedCount));

    const fill = document.createElement('div');
    fill.className = 'progress-bar__fill';
    fill.style.width = progressPercent + '%';
    bar.appendChild(fill);
    progressCard.appendChild(bar);

    const metaText =
      '公開中：' +
      totalReady +
      '単元 ／ あとで復習：' +
      reviewCount +
      '単元 ／ 準備中：' +
      (units.length - totalReady) +
      '単元';
    progressCard.appendChild(createTextEl('p', metaText, 'progress-card__meta'));
    appRoot.appendChild(progressCard);

    // ステップ2：簡易フィルター（「すべて」「復習リスト」「完了済み」）
    const filterBar = document.createElement('div');
    filterBar.className = 'filter-bar';
    filterBar.setAttribute('role', 'group');
    filterBar.setAttribute('aria-label', '単元の表示切り替え');

    const filterOptions = [
      { key: FILTER.ALL, label: 'すべて', count: units.length },
      { key: FILTER.REVIEW, label: '復習リスト', count: reviewCount },
      { key: FILTER.COMPLETED, label: '完了済み', count: completedCount }
    ];

    filterOptions.forEach((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isActive = state.activeFilter === opt.key;
      btn.className = 'filter-btn' + (isActive ? ' is-active' : '');
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');

      btn.appendChild(createTextEl('span', opt.label));
      btn.appendChild(createTextEl('span', '(' + opt.count + ')', 'filter-btn__count'));

      btn.addEventListener('click', () => {
        if (state.activeFilter === opt.key) return;
        state.activeFilter = opt.key;
        renderTopPage();
      });

      filterBar.appendChild(btn);
    });
    appRoot.appendChild(filterBar);

    // 選択中のフィルターに合わせて単元を絞り込みます
    const filteredUnits = units.filter((u) => {
      if (!u) return false;
      if (state.activeFilter === FILTER.ALL) return true;
      if (u.status !== 'ready') return false;
      if (state.activeFilter === FILTER.REVIEW) {
        return getUnitStatus(u.id) === STATUS.REVIEW;
      }
      if (state.activeFilter === FILTER.COMPLETED) {
        return getUnitStatus(u.id) === STATUS.COMPLETED;
      }
      return true;
    });

    // 絞り込み結果が0件のときは、分かりやすい案内カードを表示します
    if (filteredUnits.length === 0) {
      appRoot.appendChild(createEmptyFilterCard(state.activeFilter));
    } else {
      // Phaseごとの単元一覧を描画
      phases.forEach((phaseObj) => {
        const phaseUnits = filteredUnits.filter((u) => u && u.phase === phaseObj.phase);
        if (phaseUnits.length === 0) return;

        const phaseSection = document.createElement('section');
        phaseSection.className = 'phase-section';

        phaseSection.appendChild(
          createTextEl('h2', phaseObj.title || 'Phase ' + phaseObj.phase, 'phase-section__title')
        );
        if (phaseObj.goal) {
          phaseSection.appendChild(createTextEl('p', phaseObj.goal, 'phase-section__goal'));
        }

        const listEl = document.createElement('div');
        listEl.className = 'unit-list';

        phaseUnits.forEach((unit) => {
          listEl.appendChild(createUnitListCard(unit));
        });

        phaseSection.appendChild(listEl);
        appRoot.appendChild(phaseSection);
      });

      // 将来の単元追加時に phases に一致しない phase 番号が書かれていても黙って消えないようにします
      const knownPhaseNumbers = new Set(phases.map((p) => p && p.phase));
      const unclassifiedUnits = filteredUnits.filter(
        (u) => u && !knownPhaseNumbers.has(u.phase)
      );
      if (unclassifiedUnits.length > 0) {
        const fallbackSection = document.createElement('section');
        fallbackSection.className = 'phase-section';
        fallbackSection.appendChild(
          createTextEl('h2', 'その他の単元（Phase未分類）', 'phase-section__title')
        );
        fallbackSection.appendChild(
          createTextEl(
            'p',
            '目次データ（data/units.json）の phases 一覧に一致しない単元を安全に表示しています。',
            'phase-section__goal'
          )
        );
        const listEl = document.createElement('div');
        listEl.className = 'unit-list';
        unclassifiedUnits.forEach((unit) => {
          listEl.appendChild(createUnitListCard(unit));
        });
        fallbackSection.appendChild(listEl);
        appRoot.appendChild(fallbackSection);
      }
    }

    // ステップ2：バックアップ管理カード（書き出し・読み込み復元・初期化）
    appRoot.appendChild(createBackupCard());
  }

  /** フィルター結果が0件のときに表示する案内カードを作ります */
  function createEmptyFilterCard(filterKey) {
    const box = document.createElement('section');
    box.className = 'empty-state-card';

    let title = '該当する単元はありません';
    let desc = 'フィルターを切り替えて確認してください。';

    if (filterKey === FILTER.REVIEW) {
      title = '復習リストに登録された単元はまだありません';
      desc =
        '確認クイズで間違えた単元や、単元ページで「あとで復習」を押した単元がここに表示されます。';
    } else if (filterKey === FILTER.COMPLETED) {
      title = '完了済みの単元はまだありません';
      desc = '単元ページで「理解した（完了）」ボタンを押すと、ここに表示されます。';
    }

    box.appendChild(createTextEl('h2', title, 'empty-state-card__title'));
    box.appendChild(createTextEl('p', desc, 'empty-state-card__desc'));

    if (filterKey !== FILTER.ALL) {
      const showAllBtn = createTextEl('button', 'すべての単元を表示する', 'empty-state-card__btn');
      showAllBtn.type = 'button';
      showAllBtn.addEventListener('click', () => {
        state.activeFilter = FILTER.ALL;
        renderTopPage();
      });
      box.appendChild(showAllBtn);
    }

    return box;
  }

  /** トップ画面下部の「学習記録のバックアップ・管理」カードを作ります */
  function createBackupCard() {
    const card = document.createElement('section');
    card.className = 'card backup-card';

    card.appendChild(createTextEl('h2', '学習記録のバックアップ・管理', 'section-heading'));
    card.appendChild(
      createTextEl(
        'p',
        '学習記録をJSONファイルとして保存したり、保存したファイルから復元したりできます。復元や初期化の前には必ず確認画面が出ます。',
        'backup-card__desc'
      )
    );

    const actions = document.createElement('div');
    actions.className = 'backup-actions';

    // 1. 書き出しボタン
    const exportBtn = createTextEl(
      'button',
      '学習記録を書き出す（保存）',
      'backup-btn backup-btn--export'
    );
    exportBtn.type = 'button';
    exportBtn.addEventListener('click', exportProgressBackup);
    actions.appendChild(exportBtn);

    // 2. 読み込み復元ボタン（裏側のファイル選択欄と連動）
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.className = 'visually-hidden';
    fileInput.setAttribute('aria-label', '復元するバックアップJSONファイルを選択');
    fileInput.addEventListener('change', async () => {
      const selectedFile = fileInput.files && fileInput.files[0];
      // 同じファイルをあとから選び直せるように選択状態をリセットします
      fileInput.value = '';
      if (selectedFile) {
        await importProgressBackupFromFile(selectedFile);
      }
    });

    const importBtn = createTextEl(
      'button',
      'バックアップから復元する',
      'backup-btn backup-btn--import'
    );
    importBtn.type = 'button';
    importBtn.addEventListener('click', () => {
      fileInput.click();
    });
    actions.appendChild(importBtn);
    actions.appendChild(fileInput);

    // 3. 初期化ボタン
    const resetBtn = createTextEl(
      'button',
      '学習記録を初期化する',
      'backup-btn backup-btn--reset'
    );
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', resetAllProgress);
    actions.appendChild(resetBtn);

    card.appendChild(actions);

    // 直近のバックアップ操作の結果またはエラーがあれば枠内に表示します
    if (state.backupFeedback && state.backupFeedback.message) {
      const fb = createTextEl(
        'div',
        state.backupFeedback.message,
        'backup-feedback backup-feedback--' + state.backupFeedback.type
      );
      fb.setAttribute('role', state.backupFeedback.type === 'error' ? 'alert' : 'status');
      card.appendChild(fb);
    }

    return card;
  }

  /** トップ画面に並べる単元カードを1つ作ります */
  function createUnitListCard(unit) {
    const isReady = unit.status === 'ready';

    // 公開中は押せるボタン、準備中は押せない領域として作成します
    const card = document.createElement(isReady ? 'button' : 'div');
    card.className = 'unit-card ' + (isReady ? 'unit-card--ready' : 'unit-card--coming-soon');

    if (isReady) {
      card.type = 'button';
      card.addEventListener('click', () => {
        navigateToUnit(unit.id);
      });
    } else {
      card.setAttribute('aria-disabled', 'true');
    }

    // 上段：単元番号・科目・任意バッジ・ステータスバッジ
    const topRow = document.createElement('div');
    topRow.className = 'unit-card__top';

    const leftMeta = document.createElement('div');
    leftMeta.className = 'unit-card__meta-left';
    leftMeta.appendChild(createTextEl('span', unit.id, 'unit-card__id'));
    if (unit.subject) {
      leftMeta.appendChild(createTextEl('span', unit.subject, 'badge badge--subject'));
    }
    if (unit.isOptional) {
      leftMeta.appendChild(createTextEl('span', '選択・発展', 'badge badge--optional'));
    }
    topRow.appendChild(leftMeta);

    if (isReady) {
      topRow.appendChild(createStatusBadge(getUnitStatus(unit.id)));
    } else {
      topRow.appendChild(createTextEl('span', '準備中', 'badge badge--coming-soon'));
    }
    card.appendChild(topRow);

    // タイトル
    const titleLabel = unit.id + '. [' + (unit.subject || '') + '] ' + (unit.title || '');
    card.appendChild(createTextEl('h3', titleLabel, 'unit-card__title'));

    // 主な学習トピック一覧
    if (Array.isArray(unit.topics) && unit.topics.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'unit-card__topics';
      unit.topics.forEach((topic) => {
        ul.appendChild(createTextEl('li', topic));
      });
      card.appendChild(ul);
    }

    if (isReady) {
      card.appendChild(createTextEl('div', '学習をひらく →', 'unit-card__cta'));
    }

    return card;
  }

  // --- 8. 単元ページの描画（5セクション＋4択クイズ＋ステータス操作） ---

  async function renderUnitPage(unitMeta, routeToken) {
    // 将来の単元追加時に dataFile が未設定・空でもクラッシュさせずエラー画面を出します
    if (typeof unitMeta.dataFile !== 'string' || !unitMeta.dataFile.trim()) {
      renderLoadError(
        '単元データの場所が設定されていません',
        '目次データ（data/units.json）のこの単元に dataFile（教材ファイルのパス）が正しく設定されていません。',
        '単元ID：' + unitMeta.id,
        true
      );
      return;
    }

    appRoot.textContent = '';
    const loadingBox = document.createElement('div');
    loadingBox.className = 'loading-box';
    loadingBox.appendChild(createTextEl('p', '単元データを読み込んでいます...'));
    appRoot.appendChild(loadingBox);

    // 教材データ（例：./data/1-1.json）を読み込みます
    let unitData;
    try {
      const trimmedPath = unitMeta.dataFile.trim();
      const filePath = trimmedPath.startsWith('./') ? trimmedPath : './' + trimmedPath;
      unitData = await fetchJsonSafely(filePath);
    } catch (err) {
      // 読み込み中にすでに別画面へ移動していた場合は、古いエラーで画面を上書きしません
      if (routeToken !== state.routeToken) return;

      if (err.code === 'FILE_PROTOCOL') {
        renderFileProtocolGuide();
      } else {
        renderLoadError(
          '単元データの読み込みに失敗しました',
          '教材ファイルが見つからないか、データ形式に誤りがある可能性があります。トップ画面へ戻って確認してください。',
          err.detail || err.message,
          true
        );
      }
      return;
    }

    // 読み込み完了前に別画面へ移動していた場合は、古い単元データで画面を上書きしません
    if (routeToken !== state.routeToken) return;

    // 読み込み完了後にページ全体を組み立てます
    appRoot.textContent = '';
    const unitId = unitMeta.id;
    const sections = unitData.sections || {};

    // ステータス表示を連動して更新するための参照を保持します
    const statusUiRefs = {
      stickyBadgeSlot: null,
      completeBtn: null,
      reviewBtn: null
    };

    /** 画面上のステータスバッジとボタンの見た目を最新状態へ揃えます */
    function syncStatusUI() {
      const currentStatus = getUnitStatus(unitId);

      if (statusUiRefs.stickyBadgeSlot) {
        statusUiRefs.stickyBadgeSlot.textContent = '';
        statusUiRefs.stickyBadgeSlot.appendChild(createStatusBadge(currentStatus));
      }
      if (statusUiRefs.completeBtn) {
        statusUiRefs.completeBtn.classList.toggle('is-active', currentStatus === STATUS.COMPLETED);
        statusUiRefs.completeBtn.textContent =
          currentStatus === STATUS.COMPLETED ? '✓ 理解した（完了済み）' : '理解した（完了）';
      }
      if (statusUiRefs.reviewBtn) {
        statusUiRefs.reviewBtn.classList.toggle('is-active', currentStatus === STATUS.REVIEW);
        statusUiRefs.reviewBtn.textContent =
          currentStatus === STATUS.REVIEW ? '★ あとで復習（登録中）' : 'あとで復習';
      }
    }

    // 上部固定バー（縦長ページでも戻る操作と現在ステータスがすぐ見える）
    const stickyBar = document.createElement('div');
    stickyBar.className = 'unit-sticky-bar';

    const backBtn = createTextEl('button', '← 一覧へ戻る', 'back-btn');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => {
      navigateToTop();
    });
    stickyBar.appendChild(backBtn);

    const statusWrap = document.createElement('div');
    statusWrap.className = 'unit-sticky-bar__status';
    statusWrap.appendChild(createTextEl('span', '現在：'));
    const badgeSlot = document.createElement('span');
    statusUiRefs.stickyBadgeSlot = badgeSlot;
    statusWrap.appendChild(badgeSlot);
    stickyBar.appendChild(statusWrap);
    appRoot.appendChild(stickyBar);

    // 単元タイトルカード
    const titleCard = document.createElement('section');
    titleCard.className = 'card';
    const metaRow = document.createElement('div');
    metaRow.className = 'unit-header-card__meta';
    metaRow.appendChild(createTextEl('span', unitId, 'unit-card__id'));
    if (unitData.subject || unitMeta.subject) {
      metaRow.appendChild(
        createTextEl('span', unitData.subject || unitMeta.subject, 'badge badge--subject')
      );
    }
    titleCard.appendChild(metaRow);
    titleCard.appendChild(
      createTextEl(
        'h1',
        unitId + '. [' + (unitData.subject || unitMeta.subject) + '] ' + (unitData.title || unitMeta.title),
        'unit-header-card__title'
      )
    );
    appRoot.appendChild(titleCard);

    // ① この単元の役割
    if (sections.role) {
      const card = createSectionCard(sections.role.heading || '① この単元の役割');
      (sections.role.paragraphs || []).forEach((text) => {
        card.appendChild(createTextEl('p', text, 'content-paragraph'));
      });
      appendOptionalImage(card, sections.role.image);
      appRoot.appendChild(card);
    }

    // ② 前提となる単元・知識
    if (sections.prerequisites) {
      const card = createSectionCard(sections.prerequisites.heading || '② 前提となる単元・知識');
      if (sections.prerequisites.note) {
        card.appendChild(createTextEl('p', sections.prerequisites.note, 'content-paragraph'));
      }
      if (Array.isArray(sections.prerequisites.items) && sections.prerequisites.items.length > 0) {
        const ul = document.createElement('ul');
        ul.className = 'content-list';
        sections.prerequisites.items.forEach((item) => {
          ul.appendChild(createTextEl('li', item));
        });
        card.appendChild(ul);
      }
      appendOptionalImage(card, sections.prerequisites.image);
      appRoot.appendChild(card);
    }

    // ③ 主要な公式と「操作の抽象化」
    if (sections.formulas) {
      const card = createSectionCard(
        sections.formulas.heading || '③ 主要な公式と「操作の抽象化」'
      );
      (sections.formulas.items || []).forEach((item) => {
        const block = document.createElement('div');
        block.className = 'sub-block';

        if (item.title) {
          block.appendChild(createTextEl('h3', item.title, 'sub-block__title'));
        }
        if (item.abstraction) {
          block.appendChild(createTextEl('p', item.abstraction, 'content-paragraph'));
        }

        // 公式は配列（formulas）でも単一文字（formula）でも表示できるように対応
        const formulaList = Array.isArray(item.formulas)
          ? item.formulas
          : item.formula
            ? [item.formula]
            : [];
        formulaList.forEach((formulaText) => {
          block.appendChild(createTextEl('div', formulaText, 'formula-line'));
        });

        appendOptionalImage(block, item.image);

        if (item.notes) {
          block.appendChild(createTextEl('p', item.notes, 'sub-block__note'));
        }
        card.appendChild(block);
      });
      appRoot.appendChild(card);
    }

    // ④ つまずきやすいポイント・よくある誤解
    if (sections.pitfalls) {
      const card = createSectionCard(
        sections.pitfalls.heading || '④ つまずきやすいポイント・よくある誤解'
      );
      (sections.pitfalls.items || []).forEach((item) => {
        const pitfall = document.createElement('div');
        pitfall.className = 'pitfall-item';
        if (item.title) {
          pitfall.appendChild(createTextEl('h3', item.title, 'pitfall-item__title'));
        }
        if (item.detail) {
          pitfall.appendChild(createTextEl('p', item.detail, 'pitfall-item__detail'));
        }
        appendOptionalImage(pitfall, item.image);
        card.appendChild(pitfall);
      });
      appRoot.appendChild(card);
    }

    // ⑤ 仕組みがわかる最小の例題（タップで開閉できる解説ボタン付き）
    if (sections.examples) {
      const card = createSectionCard(sections.examples.heading || '⑤ 仕組みがわかる最小の例題');
      (sections.examples.items || []).forEach((ex, index) => {
        const exBox = document.createElement('div');
        exBox.className = 'example-item';

        if (ex.title) {
          exBox.appendChild(createTextEl('h3', ex.title, 'example-item__title'));
        }
        if (ex.problem) {
          exBox.appendChild(createTextEl('p', ex.problem, 'example-item__problem'));
        }
        appendOptionalImage(exBox, ex.image);

        const solutionId = 'example-solution-' + index;
        const toggleBtn = createTextEl('button', '解説・途中式を見る', 'toggle-btn');
        toggleBtn.type = 'button';
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.setAttribute('aria-controls', solutionId);

        const solutionPanel = document.createElement('div');
        solutionPanel.id = solutionId;
        solutionPanel.className = 'example-solution';
        solutionPanel.hidden = true;

        if (Array.isArray(ex.steps) && ex.steps.length > 0) {
          const ol = document.createElement('ol');
          ol.className = 'example-solution__steps';
          ex.steps.forEach((stepText) => {
            ol.appendChild(createTextEl('li', stepText));
          });
          solutionPanel.appendChild(ol);
        }

        if (ex.answer) {
          solutionPanel.appendChild(
            createTextEl('p', '答え：' + ex.answer, 'example-solution__answer')
          );
        }

        toggleBtn.addEventListener('click', () => {
          const willOpen = solutionPanel.hidden;
          solutionPanel.hidden = !willOpen;
          toggleBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
          toggleBtn.textContent = willOpen ? '解説・途中式を閉じる' : '解説・途中式を見る';
        });

        exBox.appendChild(toggleBtn);
        exBox.appendChild(solutionPanel);
        card.appendChild(exBox);
      });
      appRoot.appendChild(card);
    }

    // 確認クイズ（4択）セクション
    if (Array.isArray(unitData.quiz) && unitData.quiz.length > 0) {
      const quizSection = buildQuizSection(unitId, unitData.quiz, () => {
        syncStatusUI();
      });
      appRoot.appendChild(quizSection);
    }

    // 学習ステータス手動操作セクション（「理解した（完了）」「あとで復習」）
    const actionCard = createSectionCard('学習ステータスの記録');
    actionCard.appendChild(
      createTextEl(
        'p',
        '内容に納得できたら「理解した（完了）」を押してください。もう一度見直したいときは「あとで復習」へ登録できます（押した瞬間に自動保存されます）。',
        'status-action-card__desc'
      )
    );

    const btnRow = document.createElement('div');
    btnRow.className = 'status-action-buttons';

    const completeBtn = createTextEl('button', '理解した（完了）', 'action-btn action-btn--complete');
    completeBtn.type = 'button';
    completeBtn.addEventListener('click', () => {
      setUnitStatus(unitId, STATUS.COMPLETED);
      syncStatusUI();
      showToast('この単元を「完了」に記録しました！');
    });

    const reviewBtn = createTextEl('button', 'あとで復習', 'action-btn action-btn--review');
    reviewBtn.type = 'button';
    reviewBtn.addEventListener('click', () => {
      setUnitStatus(unitId, STATUS.REVIEW);
      syncStatusUI();
      showToast('この単元を「あとで復習」に登録しました。');
    });

    statusUiRefs.completeBtn = completeBtn;
    statusUiRefs.reviewBtn = reviewBtn;

    btnRow.appendChild(completeBtn);
    btnRow.appendChild(reviewBtn);
    actionCard.appendChild(btnRow);
    appRoot.appendChild(actionCard);

    // ステータス表示を初期化し、ページ全体へ数式清書（KaTeX）を適用します
    syncStatusUI();
    renderMathSafely(appRoot);
  }

  /** 単元ページ内の見出し付きカード枠を作ります */
  function createSectionCard(headingText) {
    const section = document.createElement('section');
    section.className = 'card';
    section.appendChild(createTextEl('h2', headingText, 'section-heading'));
    return section;
  }

  /** 任意の image 項目がある場合だけカード内へ図を追加します */
  function appendOptionalImage(parentEl, imageData) {
    const figure = createOptionalImageBlock(imageData);
    if (figure) parentEl.appendChild(figure);
  }

  /**
   * 確認クイズ（4択）カード群を組み立てます。
   * - 1問でも間違えたら、完了済みであっても自動で「あとで復習」に切り替えます
   * - 全問正解しても自動で「完了」にはせず、手動ボタンで完了してもらいます
   * - 「もう一度解く」ボタンで何度でも解き直せます
   */
  function buildQuizSection(unitId, quizItems, onStatusChanged) {
    const card = document.createElement('section');
    card.className = 'card';

    const header = document.createElement('div');
    header.className = 'quiz-header';
    header.appendChild(
      createTextEl('h2', '確認クイズ（全' + quizItems.length + '問・4択）', 'section-heading')
    );

    const resetBtn = createTextEl('button', 'もう一度解く（リセット）', 'quiz-reset-btn');
    resetBtn.type = 'button';
    header.appendChild(resetBtn);
    card.appendChild(header);

    card.appendChild(
      createTextEl(
        'p',
        '1問でも間違えると、この単元は自動で「あとで復習」に切り替わります（全問正解しても自動では「完了」になりません）。',
        'quiz-intro'
      )
    );

    const quizListContainer = document.createElement('div');
    const summaryEl = document.createElement('div');
    summaryEl.className = 'quiz-summary';
    summaryEl.hidden = true;

    card.appendChild(quizListContainer);
    card.appendChild(summaryEl);

    // クイズを描画（およびリセット時に再描画）する関数
    function renderQuizItems() {
      quizListContainer.textContent = '';
      summaryEl.hidden = true;
      summaryEl.textContent = '';

      const results = new Array(quizItems.length).fill(null);

      function updateQuizSummary() {
        const answeredCount = results.filter((r) => r !== null).length;
        if (answeredCount < quizItems.length) return;

        const correctCount = results.filter((r) => r === true).length;
        summaryEl.hidden = false;

        if (correctCount === quizItems.length) {
          summaryEl.textContent =
            '結果：' +
            correctCount +
            ' / ' +
            quizItems.length +
            ' 問正解（全問正解）！内容に納得できたら、下の「理解した（完了）」ボタンを押して記録しましょう。';
        } else {
          summaryEl.textContent =
            '結果：' +
            correctCount +
            ' / ' +
            quizItems.length +
            ' 問正解。間違えた問題の解説を確認し、「もう一度解く」で再挑戦できます（ステータスは「あとで復習」になっています）。';
        }
      }

      quizItems.forEach((q, qIndex) => {
        const qBox = document.createElement('div');
        qBox.className = 'quiz-card';

        const labelText =
          '第' + (qIndex + 1) + '問' + (q.topic ? '（' + q.topic + '）' : '');
        qBox.appendChild(createTextEl('span', labelText, 'quiz-card__label'));
        qBox.appendChild(createTextEl('p', q.question, 'quiz-card__question'));
        appendOptionalImage(qBox, q.image);

        const choicesWrap = document.createElement('div');
        choicesWrap.className = 'quiz-choices';

        const feedbackBox = document.createElement('div');
        feedbackBox.className = 'quiz-feedback';
        feedbackBox.hidden = true;

        const choiceButtons = [];

        (q.choices || []).forEach((choiceText, choiceIndex) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'quiz-choice-btn';

          btn.appendChild(createTextEl('span', String(choiceIndex + 1), 'quiz-choice-btn__num'));
          btn.appendChild(createTextEl('span', choiceText, 'quiz-choice-btn__text'));

          btn.addEventListener('click', () => {
            // すでに回答済みの問題は二重クリックを無視します
            if (results[qIndex] !== null) return;

            const isCorrect = choiceIndex === q.answerIndex;
            results[qIndex] = isCorrect;

            // 全ボタンを確定状態にし、正解と選んだ選択肢を色分けします
            choiceButtons.forEach((b, idx) => {
              b.disabled = true;
              if (idx === q.answerIndex) {
                b.classList.add('quiz-choice-btn--correct');
              } else if (idx === choiceIndex && !isCorrect) {
                b.classList.add('quiz-choice-btn--wrong');
              }
            });

            // 正誤と詳しい解説を表示
            feedbackBox.textContent = '';
            feedbackBox.className =
              'quiz-feedback ' +
              (isCorrect ? 'quiz-feedback--correct' : 'quiz-feedback--wrong');
            feedbackBox.appendChild(
              createTextEl(
                'p',
                isCorrect ? '○ 正解です！' : '× 不正解です（正しい選択肢は ' + (q.answerIndex + 1) + ' 番です）',
                'quiz-feedback__result'
              )
            );
            feedbackBox.appendChild(
              createTextEl('p', q.explanation || '', 'quiz-feedback__explanation')
            );
            feedbackBox.hidden = false;

            // 解説内の数式も清書します
            renderMathSafely(feedbackBox);

            // 1問でも間違えた場合は、現在が「完了」でも自動で「あとで復習」に切り替えます
            if (!isCorrect) {
              const prevStatus = getUnitStatus(unitId);
              setUnitStatus(unitId, STATUS.REVIEW);
              onStatusChanged();
              if (prevStatus === STATUS.COMPLETED) {
                showToast('不正解があったため、「完了」から自動で「あとで復習」へ戻しました。');
              } else {
                showToast('不正解があったため、自動で「あとで復習」に登録しました。');
              }
            }

            updateQuizSummary();
          });

          choiceButtons.push(btn);
          choicesWrap.appendChild(btn);
        });

        qBox.appendChild(choicesWrap);
        qBox.appendChild(feedbackBox);
        quizListContainer.appendChild(qBox);
      });
    }

    renderQuizItems();

    // 「もう一度解く」ボタンでクイズのみリセットして再描画＋数式清書
    resetBtn.addEventListener('click', () => {
      renderQuizItems();
      renderMathSafely(quizListContainer);
      showToast('クイズをリセットしました。もう一度挑戦できます！');
    });

    return card;
  }

  // --- 9. アプリの起動処理 ---

  async function initApp() {
    // 1. まずブラウザに保存された学習記録を読み込みます
    loadProgress();

    // 2. 単元の目次データ（data/units.json）を読み込みます
    try {
      const data = await fetchJsonSafely('./data/units.json');
      if (!data || typeof data !== 'object' || !Array.isArray(data.units)) {
        throw {
          code: 'JSON_SYNTAX_ERROR',
          detail: 'data/units.json に units（単元一覧）が見つかりませんでした'
        };
      }
      state.unitsData = data;
    } catch (err) {
      if (err && err.code === 'FILE_PROTOCOL') {
        renderFileProtocolGuide();
      } else {
        renderLoadError(
          '単元目次（data/units.json）を読み込めませんでした',
          'ファイルが正しい場所にあるか、簡易サーバー経由で開いているか確認してください。',
          err && (err.detail || err.message),
          false
        );
      }
      return;
    }

    // 3. ブラウザの「戻る」「進む」ボタン（ハッシュURL変化）に反応するよう登録します
    window.addEventListener('hashchange', () => {
      handleRoute();
    });

    // 4. 現在のURLに合わせて最初の画面を表示します
    await handleRoute();
  }

  // HTMLとKaTeXの読み込み準備が整ったらアプリを起動します
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();
