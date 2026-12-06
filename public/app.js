/*
 * 页面交互区：阅读进度条、滚动入场编排、视频互斥播放、手势/键盘翻页、
 * 联系方式一键复制及 Cloudflare 服务端隐私解锁联动。
 */
(() => {
  const data = window.portfolioContent;
  if (!data) return;
  const $ = (selector) => document.querySelector(selector);
  const html = (value) => String(value ?? '');
  const withBreaks = (value) => html(value).replace(/\n/g, '<br />');

  // 页面切至后台时暂停环境微动画，减少 CPU/GPU 消耗。
  document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('is-tab-hidden', document.hidden);
  });

  // 顶部极细阅读进度条（纯 transform: scaleX，零重排）。
  const progressBar = $('#scroll-progress-bar');
  let progressRaf = 0;
  const syncScrollProgress = () => {
    progressRaf = 0;
    if (!progressBar) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  };
  const scheduleScrollProgress = () => {
    if (!progressRaf) progressRaf = requestAnimationFrame(syncScrollProgress);
  };
  window.addEventListener('scroll', scheduleScrollProgress, { passive: true });
  window.addEventListener('resize', scheduleScrollProgress, { passive: true });
  syncScrollProgress();

  // 滚动入场编排（IntersectionObserver + 尊重 prefers-reduced-motion）。
  const revealNodes = [...document.querySelectorAll('[data-reveal]')];
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    revealNodes.forEach((node) => node.classList.add('is-revealed'));
  } else {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -36px 0px' });
    revealNodes.forEach((node) => revealObserver.observe(node));
  }

  // 视频互斥播放：任意视频开始播放时，自动暂停页面内其他正在播放的视频。
  document.addEventListener('play', (event) => {
    if (event.target?.tagName !== 'VIDEO') return;
    document.querySelectorAll('video').forEach((video) => {
      if (video !== event.target && !video.paused) video.pause();
    });
  }, true);

  // 一键复制工具函数
  const copyText = async (text, label) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const input = document.createElement('textarea');
        input.value = text;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        input.remove();
      }
      window.PortfolioPrivacy?.showToast(`已复制${label}：${text}`);
    } catch (_) {
      window.PortfolioPrivacy?.showToast(`复制失败，请手动长按复制${label}`);
    }
  };

  // 首屏 HR 解锁 / 联系按钮联动
  const heroUnlockCta = $('#hero-unlock-cta');
  if (heroUnlockCta) {
    heroUnlockCta.addEventListener('click', () => {
      if (window.PortfolioPrivacy?.isUnlocked()) {
        $('#contact')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.PortfolioPrivacy?.openModal();
      }
    });
  }

  // 图片放大预览：点击背景、关闭按钮或按 Esc 均可退出。
  const lightbox = document.createElement('div');
  lightbox.className = 'image-lightbox';
  lightbox.hidden = true;
  lightbox.innerHTML = '<button type="button" class="image-lightbox-close" aria-label="关闭图片预览">×</button><img class="image-lightbox-photo" alt="">';
  document.body.appendChild(lightbox);
  const lightboxPhoto = lightbox.querySelector('.image-lightbox-photo');
  const closeLightbox = () => {
    lightbox.hidden = true;
    document.body.classList.remove('lightbox-open');
  };
  const openLightbox = (src, alt) => {
    lightboxPhoto.src = src;
    lightboxPhoto.alt = alt;
    lightbox.hidden = false;
    document.body.classList.add('lightbox-open');
    lightbox.querySelector('.image-lightbox-close').focus();
  };
  lightbox.addEventListener('click', (event) => {
    if (event.target === lightbox || event.target.closest('.image-lightbox-close')) closeLightbox();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !lightbox.hidden) closeLightbox();
  });

  // 移动端导航：支持自动收起 + 滚动高亮当前章节。
  const nav = $('.main-nav');
  const navToggle = $('.nav-toggle');
  const siteHeader = $('.site-header');
  const closeMobileNav = () => {
    if (!nav || !navToggle) return;
    nav.classList.remove('open');
    navToggle.setAttribute('aria-expanded', 'false');
  };
  if (nav && navToggle) {
    navToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      const opened = nav.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', String(opened));
    });
    document.addEventListener('click', (event) => {
      if (nav.classList.contains('open') && !siteHeader?.contains(event.target)) {
        closeMobileNav();
      }
    });
  }
  const navLinks = [...document.querySelectorAll('.main-nav a')];
  navLinks.forEach((link) => link.addEventListener('click', closeMobileNav));
  const syncHeaderTransparency = () => siteHeader?.classList.toggle('is-scrolled', window.scrollY > 24);
  window.addEventListener('scroll', syncHeaderTransparency, { passive: true });
  syncHeaderTransparency();
  if ('IntersectionObserver' in window) {
    const sections = navLinks.map((link) => $(link.getAttribute('href'))).filter(Boolean);
    const navObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      navLinks.forEach((link) => link.classList.toggle('active', link.getAttribute('href') === `#${entry.target.id}`));
    }), { rootMargin: '-40% 0px -52% 0px', threshold: 0 });
    sections.forEach((section) => navObserver.observe(section));
  }

  const profilePhoto = $('#profile-photo');
  if (profilePhoto) profilePhoto.src = data.profilePhoto || profilePhoto.src;

  const skillLines = $('#skill-lines');
  if (skillLines) skillLines.innerHTML = data.skills.map((skill, index) => `<article><span>0${index + 1}</span><b>${html(skill.title)}</b><p>${html(skill.text)}</p></article>`).join('');

  // 扇形时间轴（含卡片翻面提示、GPU 合成层刻度、触摸滑动与键盘切换）
  const experienceStage = $('#experience-stage');
  const experienceTimeline = $('#experience-timeline');
  const experiencePrev = $('#experience-prev');
  const experienceNext = $('#experience-next');
  let stepExperience = null;
  if (experienceStage && experienceTimeline && experiencePrev && experienceNext) {
    const items = data.experience?.length ? data.experience : data.education.map((item, index) => ({ ...item, year: item.time, subtitle: '教育经历', image: data.gallery[index]?.image || data.profilePhoto }));
    let activeExperience = Math.min(2, items.length - 1);
    const relativePosition = (index) => index - activeExperience;
    experienceStage.innerHTML = items.map((item, index) => `<button class="experience-card" type="button" data-index="${index}" aria-label="查看 ${html(item.title)}"><span class="experience-card-inner"><span class="experience-card-face experience-front"><img loading="lazy" decoding="async" src="${html(item.image)}" alt="${html(item.title)}"><span><small>${html(item.year)} / ${html(item.subtitle)}</small><b>${withBreaks(item.title)}</b></span><em class="experience-flip-hint" aria-hidden="true">点击翻面 ↻</em></span><span class="experience-card-face experience-back"><small>${html(item.year)} / ${html(item.subtitle)}</small><b>${withBreaks(item.title)}</b><p>${html(item.description).replace(/\n/g, '<br />')}</p><em class="experience-flip-hint-back" aria-hidden="true">再次点击翻回 ↺</em></span></span></button>`).join('');
    experienceTimeline.innerHTML = `<span class="timeline-arc"></span><span class="timeline-hand"></span><span class="timeline-track">${items.map((item, index) => `<button type="button" data-index="${index}"><i></i><span>${html(item.year)}</span></button>`).join('')}</span>`;
    const positionTimelineTicks = () => {
      const width = experienceTimeline.getBoundingClientRect().width;
      const radius = Math.max(width * 0.66, 390);
      const centerX = width / 2;
      const step = 13 * Math.PI / 180;
      const dialTop = width < 500 ? 30 : 48;
      experienceTimeline.style.setProperty('--dial-diameter', `${radius * 2}px`);
      experienceTimeline.style.setProperty('--dial-top', `${dialTop}px`);
      experienceTimeline.querySelectorAll('.timeline-track button').forEach((tick, index) => {
        const offset = index - activeExperience;
        const angle = offset * step;
        tick.style.setProperty('--tick-x', `${(centerX + radius * Math.sin(angle)).toFixed(2)}px`);
        tick.style.setProperty('--tick-y', `${(dialTop + radius - radius * Math.cos(angle)).toFixed(2)}px`);
      });
    };
    const updateExperience = () => {
      experienceStage.querySelectorAll('.experience-card').forEach((card, index) => {
        const relative = relativePosition(index);
        card.className = `experience-card position-${relative} ${relative === 0 ? 'active' : ''}`;
        if (relative !== 0) card.classList.remove('flipped');
      });
      positionTimelineTicks();
      experienceTimeline.querySelectorAll('.timeline-track button').forEach((tick, index) => tick.classList.toggle('active', index === activeExperience));
      experiencePrev.disabled = activeExperience === 0;
      experienceNext.disabled = activeExperience === items.length - 1;
    };
    const moveExperience = (step) => {
      activeExperience = Math.max(0, Math.min(items.length - 1, activeExperience + step));
      updateExperience();
    };
    stepExperience = moveExperience;
    experienceStage.querySelectorAll('[data-index]').forEach((card) => card.addEventListener('click', () => {
      const index = Number(card.dataset.index);
      if (index === activeExperience) card.classList.toggle('flipped');
      else { activeExperience = index; updateExperience(); }
    }));
    experienceTimeline.querySelectorAll('.timeline-track button').forEach((tick) => tick.addEventListener('click', () => { activeExperience = Number(tick.dataset.index); updateExperience(); }));
    experiencePrev.addEventListener('click', () => moveExperience(-1));
    experienceNext.addEventListener('click', () => moveExperience(1));
    window.addEventListener('resize', positionTimelineTicks, { passive: true });

    // 移动端左右滑动切换经历卡片
    let touchStartX = 0;
    let touchStartY = 0;
    experienceStage.addEventListener('touchstart', (event) => {
      const touch = event.touches[0];
      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
    }, { passive: true });
    experienceStage.addEventListener('touchend', (event) => {
      const touch = event.changedTouches[0];
      const dx = touch.clientX - touchStartX;
      const dy = touch.clientY - touchStartY;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        moveExperience(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    updateExperience();
  }

  // 文案作品
  const writingList = $('#writing-list');
  const writingDetail = $('#writing-detail');
  let rerenderWriting = () => {};
  if (writingList && writingDetail) {
    let activeWriting = 0;
    let switchTimer = 0;
    const renderWritingContent = (index) => {
      const work = data.works[index];
      const story = Array.isArray(work.story) && work.story.length
        ? `<div class="detail-story">${work.story.map((paragraph) => `<p>${html(paragraph)}</p>`).join('')}</div>`
        : '';
      const idea = work.idea
        ? `<aside class="detail-note"><b>创作想法</b><p>${html(work.idea)}</p></aside>`
        : '';
      const workImage = window.p3WorkMedia?.[index];
      const videoPreviewTime = index === 1 ? 1 : .1;
      const media = work.videoSrc
        ? `<div class="work-media-card work-video-card"><video class="work-video-preview" data-preview-time="${videoPreviewTime}" preload="metadata" playsinline><source src="${html(work.videoSrc)}" type="video/mp4">当前浏览器暂不支持视频播放。</video><button class="work-video-play work-media-action" type="button" aria-label="播放${html(work.title)}"><i>▶</i><span>点击播放</span></button></div>`
        : workImage
          ? `<button class="work-media-card work-image-button" type="button" data-lightbox-src="${html(workImage.src)}" data-lightbox-alt="${html(workImage.alt)}" data-locked="${workImage.locked ? 'true' : 'false'}" aria-label="${workImage.locked ? '解锁查看实拍原图' : `放大查看${html(workImage.alt)}`}"><img loading="lazy" decoding="async" src="${html(workImage.src)}" alt="${html(workImage.alt)}"><span class="work-media-action">${workImage.locked ? '解锁看原图 🔒' : '点击放大 ↗'}</span></button>`
          : `<div class="video-slot"><span>▶</span>${html(work.video)}</div>`;
      writingDetail.innerHTML = `<p class="detail-code">WORK / ${String(index + 1).padStart(2, '0')} · ${html(work.category)}</p><h3>${html(work.title)}</h3><div class="detail-copy"><p class="detail-label">${html(work.label)}</p><p class="detail-summary">${html(work.summary)}</p>${story}${idea}</div><div class="detail-bottom"><div class="detail-meta"><p><b>完成内容</b>${html(work.stats)}</p><p><b>项目注记</b>${html(work.award)}</p></div>${media}</div>`;
      writingDetail.querySelector('.work-image-button')?.addEventListener('click', (event) => {
        const button = event.currentTarget;
        if (button.dataset.locked === 'true') {
          window.PortfolioPrivacy?.openModal('该实践现场照片包含人物与院校标识，请输入访问口令解锁原图。');
          return;
        }
        openLightbox(button.dataset.lightboxSrc, button.dataset.lightboxAlt);
      });
      writingDetail.querySelector('.work-video-play')?.addEventListener('click', async (event) => {
        const card = event.currentTarget.closest('.work-video-card');
        const video = card.querySelector('.work-video-preview');
        card.classList.add('is-playing');
        video.controls = true;
        video.currentTime = 0;
        try { await video.play(); }
        catch (_) { card.classList.remove('is-playing'); video.controls = false; }
      });
      const previewVideo = writingDetail.querySelector('.work-video-preview');
      if (previewVideo) {
        const seekToPreview = () => { previewVideo.currentTime = Number(previewVideo.dataset.previewTime || .1); };
        if (previewVideo.readyState >= 1) seekToPreview();
        else previewVideo.addEventListener('loadedmetadata', seekToPreview, { once: true });
      }
    };
    const showWriting = (index, immediate = false) => {
      activeWriting = index;
      writingList.querySelectorAll('button').forEach((button, buttonIndex) => button.classList.toggle('active', buttonIndex === index));
      window.clearTimeout(switchTimer);
      if (immediate) {
        renderWritingContent(index);
        writingDetail.classList.add('is-open');
        return;
      }
      writingDetail.classList.remove('is-open');
      switchTimer = window.setTimeout(() => {
        renderWritingContent(index);
        requestAnimationFrame(() => writingDetail.classList.add('is-open'));
      }, 110);
    };
    rerenderWriting = () => showWriting(activeWriting, true);
    writingList.innerHTML = data.works.map((work, index) => `<button class="${index === 0 ? 'active' : ''}" type="button"><span>${String(index + 1).padStart(2, '0')}</span><b>${html(work.category)}</b><i>↗</i></button>`).join('');
    writingList.querySelectorAll('button').forEach((button, index) => button.addEventListener('click', () => showWriting(index)));
    showWriting(activeWriting, true);
  }

  // 影像书
  const visualBook = $('#visual-book');
  const bookPrev = $('#book-prev');
  const bookNext = $('#book-next');
  const bookDots = $('#book-dots');
  const bookCount = $('#book-count');
  let stepBook = null;
  if (visualBook && bookPrev && bookNext && bookDots && bookCount) {
    const album = window.P4_ALBUM;
    if (!album) return;
    const tocItems = [
      { label: '序章·我是谁？', target: 1, page: 2 },
      { label: '烟花·我如何观察世界', target: 2, page: 3 },
      { label: '扎根·文字在心里生根', target: 4, page: 5 },
      { label: '攀登·每一步向上', target: 6, page: 7 }
    ];
    const tocButtons = tocItems.map(({ label, target, page }) => `<button type="button" class="album-toc-jump" data-page="${target}"><span>${label}</span><i>········</i><b>P${page}</b></button>`).join('');
    const pageCopy = album.pageCopy || {};
    const copyLines = (items) => (items || []).map((item) => `<span>${html(item)}</span>`).join('');
    const copyParagraphs = (items) => (items || []).map((item) => `<p>${html(item)}</p>`).join('');
    const contentsBody = `<p>目录</p><nav>${tocButtons}</nav>`;
    const videoHeading = `<p class="album-video-heading">${copyLines(pageCopy.videoHeading)}</p>`;
    const videoSourceMarkup = album.assets.introVideo ? `<source src="${html(album.assets.introVideo)}" type="video/mp4">` : '';
    const videoBody = `${videoHeading}<button type="button" class="album-video-frame${album.assets.introVideoLocked ? ' is-locked' : ''}" aria-label="播放创作作品视频"><video class="album-intro-video" poster="${html(album.assets.introVideoPoster)}" playsinline preload="none">${videoSourceMarkup}当前浏览器不支持视频播放。</video><span class="album-video-play" aria-hidden="true">${album.assets.introVideoLocked ? '🔒' : '▶'}</span></button>`;
    const videoPreviewBody = `${videoHeading}<div class="album-video-frame" aria-hidden="true"><img loading="lazy" decoding="async" class="album-intro-video" src="${html(album.assets.introVideoPoster)}" alt=""><span class="album-video-play">${album.assets.introVideoLocked ? '🔒' : '▶'}</span></div>`;
    const fireworkLeftCopy = `<div class="album-page-copy album-firework-left-copy"><strong>${html(pageCopy.fireworkLeft?.lead || '')}</strong>${copyParagraphs(pageCopy.fireworkLeft?.paragraphs)}</div>`;
    const fireworkRightCopy = `<div class="album-page-copy album-firework-right-copy">${copyParagraphs(pageCopy.fireworkRight)}</div>`;
    const treeCopy = `<p class="album-tree-top-copy">${copyLines(pageCopy.treeTop)}</p><p class="album-tree-bottom-copy">${copyLines(pageCopy.treeBottom)}</p>`;
    const growthCopy = `<div class="album-growth-copy">${(pageCopy.growth || []).map((paragraph) => `<p>${copyLines(paragraph)}</p>`).join('')}</div>`;
    const finalLeftBody = `<img loading="lazy" decoding="async" src="${html(album.assets.portraitNight)}" alt="夜景黑白人像">`;
    const finalRightBody = `<img loading="lazy" decoding="async" src="${html(album.assets.portraitSign)}" alt="黑白人像手势照"><img loading="lazy" decoding="async" src="${html(album.assets.portraitPose)}" alt="黑白人像姿态照">`;
    const pages = [
      `<article class="flip-page album-contents-page album-pdf-contents">${contentsBody}</article>`,
      `<article class="flip-page album-video-page">${videoBody}</article>`,
      `<article class="flip-page album-firework-left-page"><img loading="lazy" decoding="async" src="${html(album.assets.fireworkMain)}" alt="彩铅烟花">${fireworkLeftCopy}</article>`,
      `<article class="flip-page album-firework-right-page"><img loading="lazy" decoding="async" class="firework-scatter" src="${html(album.assets.fireworkScatter)}" alt="散开的烟花"><img loading="lazy" decoding="async" class="firework-haze" src="${html(album.assets.fireworkHaze)}" alt="淡色烟花光晕">${fireworkRightCopy}</article>`,
      `<article class="flip-page album-leaves-page"><img loading="lazy" decoding="async" src="${html(album.assets.leafNotes)}" alt="写着随笔的三片树叶"></article>`,
      `<article class="flip-page album-bare-tree-page"><img loading="lazy" decoding="async" src="${html(album.assets.bareTree)}" alt="枯树与飞鸟">${treeCopy}</article>`,
      `<article class="flip-page album-blank-page album-growth-page">${growthCopy}</article>`,
      `<article class="flip-page album-photo-pair-page"><div><img loading="lazy" decoding="async" src="${html(album.assets.seaSilhouette)}" alt="海边张开双臂的人物剪影"><img loading="lazy" decoding="async" src="${html(album.assets.groupSilhouette)}" alt="举起手的人群剪影"></div></article>`,
      `<article class="flip-page album-portrait-page">${finalLeftBody}</article>`,
      `<article class="flip-page album-portraits-page">${finalRightBody}</article>`
    ];
    visualBook.innerHTML = pages.join('');
    const PageFlip = window.St?.PageFlip;
    if (PageFlip) {
      const bookStage = visualBook.closest('.book-stage');
      const book = new PageFlip(visualBook, { width: 440, height: 622, size: 'stretch', minWidth: 240, maxWidth: 480, minHeight: 339, maxHeight: 678, showCover: false, maxShadowOpacity: .22, mobileScrollSupport: false, useMouseEvents: true, flippingTime: 760 });
      book.loadFromHTML(visualBook.querySelectorAll('.flip-page'));
      const lastInnerPage = pages.length - 2;
      const coverFlipDuration = 920;
      const coverShiftDuration = 800;
      let coverState = 'front-closed';
      let coverTimer = null;

      if (bookStage) {
        bookStage.querySelector('.book-cover-layer')?.remove();
        const coverLayer = document.createElement('div');
        coverLayer.className = 'book-cover-layer';
        coverLayer.setAttribute('aria-hidden', 'true');
        coverLayer.innerHTML = `
          <div class="book-cover-preview book-front-preview">
            <section class="book-preview-page book-preview-right album-video-page">${videoPreviewBody}</section>
            <section class="book-preview-page book-preview-mobile album-contents-page album-pdf-contents">${contentsBody}</section>
          </div>
          <div class="book-cover-preview book-back-preview">
            <section class="book-preview-page book-preview-left album-portrait-page">${finalLeftBody}</section>
          </div>
          <div class="book-cover-slab book-front-slab">
            <section class="book-cover-face book-cover-outer"><p>PORTFOLIO / 2026</p><h3>Visual<br />Diary.</h3><span>一册关于光、镜头与正在发生的故事</span></section>
            <section class="book-cover-face book-cover-inner album-contents-page album-pdf-contents">${contentsBody}</section>
          </div>
          <div class="book-cover-slab book-back-slab">
            <section class="book-cover-face book-cover-outer book-back-outer"><p>END OF VISUAL DIARY</p><span class="album-back-sign">NOVA / 2026</span></section>
            <section class="book-cover-face book-cover-inner album-portraits-page">${finalRightBody}</section>
          </div>`;
        bookStage.appendChild(coverLayer);
      }

      const updateBookStatus = (page) => {
        const isSinglePage = window.matchMedia('(max-width: 760px)').matches;
        const singleLabels = ['目录', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'];
        const spreadLabels = ['目录 · P2', 'P3–P4', 'P5–P6', 'P7–P8', 'P9–P10'];
        const safePage = Math.max(0, Math.min(page, pages.length - 1));
        const activeIndex = isSinglePage ? safePage : Math.floor(safePage / 2);
        const dotCount = isSinglePage ? pages.length : Math.ceil(pages.length / 2);
        bookCount.textContent = isSinglePage ? singleLabels[safePage] : spreadLabels[activeIndex];
        bookDots.innerHTML = Array.from({ length: dotCount }, (_, index) => {
          const target = isSinglePage ? index : index * 2;
          const label = isSinglePage ? singleLabels[index] : spreadLabels[index];
          return `<button type="button" data-page="${target}" class="${activeIndex === index ? 'active' : ''}" aria-label="跳至 ${label}"></button>`;
        }).join('');
        bookDots.querySelectorAll('button').forEach((dot) => dot.addEventListener('click', () => book.turnToPage(Number(dot.dataset.page))));
      };
      const updateClosedStatus = (side) => {
        bookDots.innerHTML = '';
        bookCount.textContent = side === 'front' ? 'P1 · 封面' : '封底';
      };
      const setInnerBookVisible = (visible) => {
        visualBook.classList.toggle('cover-book-hidden', !visible);
        visualBook.setAttribute('aria-hidden', String(!visible));
      };
      const setCoverState = (nextState) => {
        coverState = nextState;
        if (!bookStage) return;
        const states = ['cover-front-closed', 'cover-front-opening', 'cover-front-expanding', 'cover-front-closing-ready', 'cover-front-closing', 'cover-front-returning', 'cover-back-closed', 'cover-back-opening', 'cover-back-expanding', 'cover-back-closing-ready', 'cover-back-closing', 'cover-back-returning', 'cover-open'];
        bookStage.classList.remove(...states);
        bookStage.classList.add(`cover-${nextState}`);
        const isTransition = nextState !== 'open' && !nextState.endsWith('closed');
        bookPrev.disabled = isTransition || nextState === 'front-closed';
        bookNext.disabled = isTransition || nextState === 'back-closed';
        if (nextState === 'front-closed') updateClosedStatus('front');
        if (nextState === 'back-closed') updateClosedStatus('back');
      };
      const after = (delay) => new Promise((resolve) => {
        window.clearTimeout(coverTimer);
        coverTimer = window.setTimeout(resolve, delay);
      });
      const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const openFrontCover = async () => {
        if (coverState !== 'front-closed') return;
        book.turnToPage(0);
        setCoverState('front-opening');
        await after(coverFlipDuration);
        if (coverState !== 'front-opening') return;
        setCoverState('front-expanding');
        await after(coverShiftDuration);
        if (coverState !== 'front-expanding') return;
        setInnerBookVisible(true);
        await nextFrame();
        setCoverState('open');
        updateBookStatus(book.getCurrentPageIndex());
      };
      const closeFrontCover = async () => {
        if (coverState !== 'open' || book.getCurrentPageIndex() !== 0) return;
        setInnerBookVisible(false);
        setCoverState('front-closing-ready');
        await nextFrame();
        setCoverState('front-closing');
        await after(coverFlipDuration);
        if (coverState !== 'front-closing') return;
        setCoverState('front-returning');
        await after(coverShiftDuration);
        if (coverState === 'front-returning') setCoverState('front-closed');
      };
      const openBackCover = async () => {
        if (coverState !== 'back-closed') return;
        book.turnToPage(lastInnerPage);
        setCoverState('back-opening');
        await after(coverFlipDuration);
        if (coverState !== 'back-opening') return;
        setCoverState('back-expanding');
        await after(coverShiftDuration);
        if (coverState !== 'back-expanding') return;
        setInnerBookVisible(true);
        await nextFrame();
        setCoverState('open');
        updateBookStatus(book.getCurrentPageIndex());
      };
      const closeBackCover = async () => {
        if (coverState !== 'open' || book.getCurrentPageIndex() !== lastInnerPage) return;
        setInnerBookVisible(false);
        setCoverState('back-closing-ready');
        await nextFrame();
        setCoverState('back-closing');
        await after(coverFlipDuration);
        if (coverState !== 'back-closing') return;
        setCoverState('back-returning');
        await after(coverShiftDuration);
        if (coverState === 'back-returning') setCoverState('back-closed');
      };
      const protectPageInteraction = (element) => {
        if (!element) return;
        ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend'].forEach((type) => {
          element.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
        });
      };
      book.on('flip', (event) => updateBookStatus(event.data));
      let statusLayoutIsSingle = window.matchMedia('(max-width: 760px)').matches;
      window.addEventListener('resize', () => {
        const nextLayoutIsSingle = window.matchMedia('(max-width: 760px)').matches;
        if (nextLayoutIsSingle === statusLayoutIsSingle) return;
        statusLayoutIsSingle = nextLayoutIsSingle;
        if (coverState === 'open') updateBookStatus(book.getCurrentPageIndex());
      }, { passive: true });
      book.on('changeState', (event) => {
        if (!bookStage) return;
        bookStage.classList.toggle('is-inner-turning', event.data === 'flipping');
      });
      const goPrevBook = () => {
        if (coverState === 'back-closed') return openBackCover();
        if (coverState !== 'open') return;
        if (book.getCurrentPageIndex() === 0) return closeFrontCover();
        book.flipPrev('top');
      };
      const goNextBook = () => {
        if (coverState === 'front-closed') return openFrontCover();
        if (coverState !== 'open') return;
        if (book.getCurrentPageIndex() === lastInnerPage) return closeBackCover();
        book.flipNext('top');
      };
      stepBook = (dir) => (dir < 0 ? goPrevBook() : goNextBook());
      bookPrev.addEventListener('click', goPrevBook);
      bookNext.addEventListener('click', goNextBook);
      const videoFrame = visualBook.querySelector('.album-video-frame');
      protectPageInteraction(videoFrame);
      videoFrame?.addEventListener('click', async (event) => {
        event.preventDefault();
        event.stopPropagation();
        const frame = event.currentTarget;
        if (frame.classList.contains('is-locked')) {
          window.PortfolioPrivacy?.openModal('该个人影像日记包含生活与人物实拍画面，请输入访问口令解锁观看。');
          return;
        }
        const video = frame.querySelector('.album-intro-video');
        if (!video) return;
        frame.classList.add('is-playing');
        video.controls = true;
        try { await video.play(); }
        catch (_) {}
      });
      visualBook.querySelectorAll('.album-toc-jump').forEach((button) => {
        protectPageInteraction(button);
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          const target = Number(button.dataset.page);
          book.turnToPage(target);
          updateBookStatus(target);
        });
      });
      setInnerBookVisible(false);
      setCoverState('front-closed');
    } else {
      visualBook.innerHTML = '<p class="book-fallback">影像书正在加载，请稍后刷新页面。</p>';
    }
  }

  // 键盘左右方向键：当经历区或影像书处于视口中央时可快捷翻页
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    if (document.body.classList.contains('privacy-modal-open') || document.body.classList.contains('lightbox-open')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const dir = event.key === 'ArrowRight' ? 1 : -1;
    const midY = window.innerHeight * 0.5;
    const expRect = $('#experience')?.getBoundingClientRect();
    const visRect = $('#visual')?.getBoundingClientRect();
    if (expRect && expRect.top < midY && expRect.bottom > midY && stepExperience) {
      stepExperience(dir);
    } else if (visRect && visRect.top < midY && visRect.bottom > midY && stepBook) {
      stepBook(dir);
    }
  });

  // 运营页
  const metrics = $('#metric-strip');
  if (metrics) metrics.innerHTML = data.stats.map((stat) => `<span><b>${html(stat.value)}</b><small>${html(stat.platform)} · ${html(stat.unit)}</small></span>`).join('');
  const socialGrid = $('#social-grid');
  if (socialGrid) {
    const screens = window.P5_PHONE_SCREENS || [];
    socialGrid.style.setProperty('--phone-count', String(screens.length));
    socialGrid.innerHTML = screens.map((screen, index) => `<button class="social-phone social-phone-${index + 1}" type="button" style="--phone-index:${index}" aria-label="放大查看：${html(screen.alt)}"><img loading="lazy" decoding="async" src="${html(screen.image)}" alt="${html(screen.alt)}"></button>`).join('');
    socialGrid.querySelectorAll('.social-phone').forEach((phone) => phone.addEventListener('click', () => {
      const image = phone.querySelector('img');
      openLightbox(image.currentSrc || image.src, image.alt);
    }));
    const syncPhoneLayout = () => {
      const needsScroll = socialGrid.scrollWidth > socialGrid.clientWidth + 1;
      socialGrid.classList.toggle('is-scrollable', needsScroll);
      socialGrid.classList.toggle('is-centered', !needsScroll);
    };
    requestAnimationFrame(syncPhoneLayout);
    window.addEventListener('resize', syncPhoneLayout, { passive: true });
    const socialLinks = $('#social-links');
    const renderSocialLinks = (posts) => {
      if (!socialLinks) return;
      socialLinks.innerHTML = (posts || []).map((post) => {
        if (post.locked || !post.url) {
          return `<button type="button" class="social-link-locked"><span>${html(post.platform)}</span>${html(post.action || '解锁查看原文')} <b>🔒</b></button>`;
        }
        return `<a href="${html(post.url)}" target="_blank" rel="noreferrer"><span>${html(post.platform)}</span>${html(post.action || '阅读全文')} <b>↗</b></a>`;
      }).join('');
      socialLinks.querySelectorAll('.social-link-locked').forEach((button) => {
        button.addEventListener('click', () => {
          window.PortfolioPrivacy?.openModal('原文链接包含真实姓名、院校或公众号主体信息，请输入访问口令解锁后跳转。');
        });
      });
    };
    renderSocialLinks(window.P5_POSTS || []);
    if ('IntersectionObserver' in window) {
      const phoneObserver = new IntersectionObserver((entries, observer) => entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in-view');
        observer.unobserve(entry.target);
      }), { threshold: .18 });
      phoneObserver.observe(socialGrid);
    } else socialGrid.classList.add('is-in-view');

    window.PortfolioPrivacy?.onUnlock(({ payload, assets }) => {
      const alts = payload.p5ScreenAlts || [];
      socialGrid.querySelectorAll('.social-phone').forEach((phone, index) => {
        const screen = screens[index];
        const img = phone.querySelector('img');
        if (!screen || !img) return;
        const privateUrl = screen.assetKey ? assets[screen.assetKey] : '';
        if (privateUrl) img.src = privateUrl;
        if (alts[index]) {
          img.alt = alts[index];
          phone.setAttribute('aria-label', `放大查看：${alts[index]}`);
        }
      });
      if (Array.isArray(payload.p5Posts) && payload.p5Posts.length) {
        renderSocialLinks(payload.p5Posts);
      }
    });
  }

  // 荣誉票根
  const honorTickets = $('#honor-tickets');
  const renderHonors = (honorsList, signature) => {
    if (!honorTickets) return;
    honorTickets.innerHTML = (honorsList || data.honors).map((honor, index) => `<article><small>ARCHIVE / ${String(index + 1).padStart(2, '0')}</small><i>✦</i><p>${html(honor)}</p><span>${html(signature)}</span></article>`).join('');
  };
  renderHonors(data.honors, 'LIN XINGYE / 2026');

  // 联系方式（公开版锁定，解锁后支持点击拨号/发邮件及一键复制）
  const contactList = $('#contact-list');
  const renderContact = (contact) => {
    if (!contactList) return;
    if (contact?.locked || (!contact?.phone && !contact?.email)) {
      contactList.innerHTML = `
        <button type="button" class="contact-locked-row"><small>PHONE</small><span>服务端隐私保护 · 点击解锁查看手机号 🔒</span></button>
        <button type="button" class="contact-locked-row"><small>EMAIL</small><span>服务端隐私保护 · 点击解锁查看邮箱 🔒</span></button>
        <button type="button" class="contact-locked-row resume">验证面试官口令 · 解锁完整简历信息 🔒</button>
      `;
      contactList.querySelectorAll('.contact-locked-row').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.PortfolioPrivacy?.openModal('联系方式与完整简历信息仅保存在服务端，请输入面试官访问口令解锁查看。');
        });
      });
      return;
    }
    const resumeMarkup = contact.resumeUrl
      ? `<a class="resume" href="${html(contact.resumeUrl)}" target="_blank" rel="noreferrer">下载完整简历 PDF ↓</a>`
      : '';
    contactList.innerHTML = `
      <div class="contact-copy-row"><a href="tel:${html(contact.phone)}"><small>PHONE</small>${html(contact.phone)}</a><button type="button" class="contact-copy-btn" data-copy="${html(contact.phone)}" data-label="手机号">复制</button></div>
      <div class="contact-copy-row"><a href="mailto:${html(contact.email)}"><small>EMAIL</small>${html(contact.email)}</a><button type="button" class="contact-copy-btn" data-copy="${html(contact.email)}" data-label="邮箱">复制</button></div>
      ${resumeMarkup}
    `;
    contactList.querySelectorAll('.contact-copy-btn').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.dataset.copy, btn.dataset.label));
    });
  };
  renderContact(data.contact);

  // 服务端解锁回调
  window.PortfolioPrivacy?.onUnlock(({ payload, assets }) => {
    const identity = payload.identity || {};
    if (heroUnlockCta) {
      heroUnlockCta.textContent = '查看联系方式 ↓';
      heroUnlockCta.classList.add('is-unlocked');
    }
    if (profilePhoto) {
      if (assets.profilePhoto) profilePhoto.src = assets.profilePhoto;
      if (identity.portraitAlt) profilePhoto.alt = identity.portraitAlt;
    }

    if (experienceStage && payload.experienceOverrides) {
      Object.entries(payload.experienceOverrides).forEach(([idxStr, override]) => {
        const idx = Number(idxStr);
        const card = experienceStage.querySelector(`.experience-card[data-index="${idx}"]`);
        if (!card) return;
        if (override.title) {
          card.setAttribute('aria-label', `查看 ${override.title}`);
          card.querySelectorAll('.experience-front b, .experience-back b').forEach((el) => {
            el.innerHTML = withBreaks(override.title);
          });
          const img = card.querySelector('.experience-front img');
          if (img) img.alt = override.title;
        }
      });
    }
    if (experienceStage && assets.experienceSchool) {
      const schoolImg = experienceStage.querySelector('.experience-card[data-index="0"] .experience-front img');
      if (schoolImg) schoolImg.src = assets.experienceSchool;
    }

    let writingChanged = false;
    if (payload.worksOverrides) {
      Object.entries(payload.worksOverrides).forEach(([idxStr, override]) => {
        const idx = Number(idxStr);
        if (data.works[idx] && override.story) {
          data.works[idx].story = override.story;
          data.works[idx].award = '记录校园里真实发生的善意与支持';
          writingChanged = true;
        }
      });
    }
    if (assets.p3Work04 && window.p3WorkMedia?.[3]) {
      window.p3WorkMedia[3] = {
        src: assets.p3Work04,
        alt: '三下乡实践团队开展夜间助农直播',
        locked: false
      };
      writingChanged = true;
    }
    if (writingChanged) rerenderWriting();

    if (visualBook && payload.p4Overrides) {
      const videoFrame = visualBook.querySelector('.album-video-frame');
      const videoEl = videoFrame?.querySelector('.album-intro-video');
      if (videoFrame && videoEl) {
        if (assets.visualDiaryPoster) videoEl.poster = assets.visualDiaryPoster;
        if (assets.visualDiaryVideo) {
          videoFrame.classList.remove('is-locked');
          if (identity.albumVideoAriaLabel) videoFrame.setAttribute('aria-label', identity.albumVideoAriaLabel);
          const playBadge = videoFrame.querySelector('.album-video-play');
          if (playBadge) playBadge.textContent = '▶';
          if (!videoEl.querySelector('source')) {
            const source = document.createElement('source');
            source.src = assets.visualDiaryVideo;
            source.type = 'video/mp4';
            videoEl.prepend(source);
            videoEl.load();
          }
        }
      }
      const previewImg = document.querySelector('.book-front-preview .album-intro-video');
      if (previewImg && assets.visualDiaryPoster) previewImg.src = assets.visualDiaryPoster;
      if (assets.visualDiaryVideo) {
        const previewPlay = document.querySelector('.book-front-preview .album-video-play');
        if (previewPlay) previewPlay.textContent = '▶';
      }
      const backSign = document.querySelector('.album-back-sign');
      if (backSign && identity.albumBackSign) backSign.textContent = identity.albumBackSign;
    }

    renderHonors(payload.honors || data.honors, identity.honorSign || 'PORTFOLIO / 2026');
    if (payload.contact) renderContact(payload.contact);
  });
})();
