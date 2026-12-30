(() => {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const closeLabel = document.documentElement.lang === "uk" ? "Закрити" : "Close";
  const appleEase = "cubic-bezier(0.22, 1, 0.36, 1)";
  const appleOut = "cubic-bezier(0.4, 0, 1, 1)";
  const LANG_KEY = "avilab-lang";

  // Persist manual EN/UK choice from .lang-switch links (destination URL wins).
  document.querySelectorAll(".lang-switch a[href]").forEach((link) => {
    link.addEventListener("click", () => {
      try {
        const url = new URL(link.href, location.href);
        const path = url.pathname.replace(/\/+$/, "") || "/";
        const isUk =
          path === "/avilab/uk" ||
          path === "/avilab/uk/index.html" ||
          path.startsWith("/avilab/uk/");
        localStorage.setItem(LANG_KEY, isUk ? "uk" : "en");
      } catch (_) {
        /* storage or URL parse unavailable — navigation still proceeds */
      }
    });
  });

  if ("scrollRestoration" in history) {
    history.scrollRestoration = "manual";
  }

  const locksOnLoad = !document.body.classList.contains("worlds");

  const hasHash = Boolean(location.hash && location.hash.length > 1);

  const forceTop = () => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };

  // Once the visitor has started to move, loading must not move the page back.
  let visitorMoved = false;
  ["wheel", "touchmove", "keydown", "pointerdown"].forEach((type) => {
    window.addEventListener(type, () => { visitorMoved = true; }, { passive: true, once: true });
  });

  const scrollToHashOrTop = () => {
    if (visitorMoved) return;
    if (hasHash) {
      const id = decodeURIComponent(location.hash.slice(1));
      const target = id ? document.getElementById(id) : null;
      if (target) {
        target.scrollIntoView({ block: "start", behavior: "auto" });
        return;
      }
    }
    forceTop();
  };

  let pinTop = !hasHash && locksOnLoad;
  const pinIfNeeded = () => {
    if (pinTop) forceTop();
  };
  const stopPin = () => {
    pinTop = false;
  };
  window.addEventListener("scroll", pinIfNeeded, { passive: true });
  window.addEventListener("wheel", stopPin, { passive: true, once: true });
  window.addEventListener("touchmove", stopPin, { passive: true, once: true });
  document.addEventListener(
    "click",
    (event) => {
      if (event.target.closest('a[href^="#"]')) stopPin();
    },
    true
  );

  scrollToHashOrTop();

  const header = document.querySelector(".site-header");
  if (header) {
    const onScroll = () => {
      header.classList.toggle("is-scrolled", window.scrollY > 6);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  const nav = document.querySelector(".nav-links");
  if (nav) {
    const tools = nav.closest(".header-tools");
    if (tools) {
      const uk = document.documentElement.lang === "uk";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "nav-toggle";
      toggle.setAttribute("aria-label", uk ? "Меню" : "Menu");
      toggle.setAttribute("aria-expanded", "false");
      toggle.innerHTML =
        '<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M3 7h16M3 15h16"/></svg>';
      const setOpen = (open) => {
        nav.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", String(open));
      };
      toggle.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
      nav.addEventListener("click", (event) => {
        if (event.target.closest("a")) setOpen(false);
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") setOpen(false);
      });
      document.addEventListener("click", (event) => {
        if (!event.target.closest(".site-header")) setOpen(false);
      });
      tools.append(toggle);
      document.documentElement.classList.add("has-nav-toggle");
    }

    const links = [...nav.querySelectorAll('a[href^="#"]')];
    const byId = new Map(
      links
        .map((link) => [link.hash.slice(1), link])
        .filter(([id]) => id)
    );
    if (byId.size && "IntersectionObserver" in window) {
      const spy = new IntersectionObserver(
        (entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
          if (!visible) return;
          const current = byId.get(visible.target.id);
          if (!current) return;
          links.forEach((link) => {
            if (link === current) link.setAttribute("aria-current", "location");
            else link.removeAttribute("aria-current");
          });
        },
        { rootMargin: "-38% 0px -52% 0px", threshold: [0, 0.2, 0.5] }
      );
      byId.forEach((_, id) => {
        const section = document.getElementById(id);
        if (section) spy.observe(section);
      });
    }
  }

  document.querySelectorAll(".lang-switch a").forEach((link) => {
    link.addEventListener("click", () => {
      if (!location.hash) return;
      const url = new URL(link.href, location.href);
      url.hash = location.hash;
      link.href = url.href;
    });
  });

  const isUk = document.documentElement.lang === "uk";
  const prevLabel = isUk ? "Попередній знімок" : "Previous screenshot";
  const nextLabel = isUk ? "Наступний знімок" : "Next screenshot";
  const chevronLeft =
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M10.2 2.3 4.5 8l5.7 5.7 1.1-1.1L6.7 8l4.6-4.6z"/></svg>';
  const chevronRight =
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5.8 2.3 4.7 3.4 9.3 8l-4.6 4.6 1.1 1.1L11.5 8z"/></svg>';

  let sheet = null;
  let sheetApi = null;
  let lastImg = null;
  let lastFocus = null;

  const lockPage = (on) => {
    document.documentElement.classList.toggle("is-sheet-open", on);
    document.body.classList.toggle("is-sheet-open", on);
  };

  const centerDelta = (from, to) => {
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = from.width / Math.max(to.width, 1);
    return { dx, dy, s };
  };

  const applyPhoto = (photo, img) => {
    photo.src = img.currentSrc || img.src;
    photo.alt = img.alt || "";
    const figure = photo.closest(".shot-sheet-phone");
    if (!figure) return;
    const sync = () => {
      figure.classList.toggle("is-wide", photo.naturalWidth > photo.naturalHeight);
    };
    if (photo.complete && photo.naturalWidth) sync();
    else photo.addEventListener("load", sync, { once: true });
  };

  const updateSheetCount = () => {
    const count = sheet?.querySelector(".shot-sheet-count");
    if (!count || !sheetApi) return;
    count.textContent = `${sheetApi.getIndex() + 1} / ${sheetApi.count}`;
  };

  const preloadNeighbors = () => {
    if (!sheetApi || sheetApi.count < 2) return;
    [-1, 1].forEach((delta) => {
      const img = sheetApi.imgAt(sheetApi.getIndex() + delta);
      if (!img) return;
      const probe = new Image();
      probe.src = img.currentSrc || img.src;
    });
  };

  const setSheetPhoto = (img, direction) => {
    const photo = sheet?.querySelector(".shot-sheet-phone img");
    if (!photo || !img) return;
    lastImg = img;
    updateSheetCount();
    preloadNeighbors();
    applyPhoto(photo, img);
    if (reduce || !direction || typeof photo.animate !== "function") return;
    photo.getAnimations().forEach((anim) => anim.cancel());
    const from = direction < 0 ? 36 : -36;
    photo.animate(
      [
        { opacity: 0.25, transform: `translateX(${from}px)` },
        { opacity: 1, transform: "none" },
      ],
      { duration: 280, easing: appleEase }
    );
  };

  let stepLock = 0;
  const sheetStep = (delta) => {
    if (!sheet || !sheetApi || sheetApi.count < 2) return;
    const now = Date.now();
    if (now - stepLock < 80) return;
    stepLock = now;
    const img = sheetApi.go(sheetApi.getIndex() + delta);
    if (img) setSheetPhoto(img, delta);
  };

  const closeSheet = () => {
    if (!sheet) return;
    const node = sheet;
    const phone = node.querySelector(".shot-sheet-phone");
    sheet = null;
    sheetApi = null;
    lockPage(false);
    node.classList.remove("is-open");

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      node.remove();
      if (lastFocus && typeof lastFocus.focus === "function") {
        lastFocus.focus({ preventScroll: true });
      }
    };

    if (reduce) {
      finish();
      return;
    }

    if (lastImg && phone && typeof phone.animate === "function") {
      const src = lastImg.getBoundingClientRect();
      const now = phone.getBoundingClientRect();
      const { dx, dy, s } = centerDelta(src, now);
      const anim = phone.animate(
        [
          { transform: "none" },
          { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
        ],
        { duration: 420, easing: appleOut, fill: "forwards" }
      );
      anim.finished.then(finish).catch(finish);
    } else {
      node.addEventListener("transitionend", finish, { once: true });
    }
    window.setTimeout(finish, 500);
  };

  const openSheet = (img, api) => {
    closeSheet();
    sheetApi = api;
    lastImg = img;
    lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    sheet = document.createElement("div");
    sheet.className = "shot-sheet";
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "shot-sheet-close";
    closeBtn.setAttribute("aria-label", closeLabel);
    closeBtn.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d="M14 1.4 12.6 0 7 5.6 1.4 0 0 1.4 5.6 7 0 12.6 1.4 14 7 8.4 12.6 14 14 12.6 8.4 7z"/></svg>';

    const figure = document.createElement("figure");
    figure.className = "shot-sheet-phone";
    const photo = document.createElement("img");
    applyPhoto(photo, img);
    figure.append(photo);

    sheet.append(closeBtn, figure);

    if (api && api.count > 1) {
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "shot-sheet-nav is-prev";
      prevBtn.setAttribute("aria-label", prevLabel);
      prevBtn.innerHTML = chevronLeft;

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "shot-sheet-nav is-next";
      nextBtn.setAttribute("aria-label", nextLabel);
      nextBtn.innerHTML = chevronRight;

      const onNav = (delta) => (event) => {
        event.preventDefault();
        event.stopPropagation();
        sheetStep(delta);
      };
      prevBtn.addEventListener("click", onNav(-1));
      nextBtn.addEventListener("click", onNav(1));

      const count = document.createElement("p");
      count.className = "shot-sheet-count";
      count.setAttribute("aria-live", "polite");

      sheet.append(prevBtn, nextBtn, count);
    }

    document.body.append(sheet);
    lockPage(true);
    updateSheetCount();
    preloadNeighbors();
    closeBtn.addEventListener("click", closeSheet);
    let swiped = false;
    let start = null;

    const gestureStart = (x, y) => {
      start = { x, y };
      swiped = false;
    };
    const gestureEnd = (x, y) => {
      if (!start) return;
      const dx = x - start.x;
      const dy = y - start.y;
      start = null;
      if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
      swiped = true;
      sheetStep(dx < 0 ? 1 : -1);
    };

    sheet.addEventListener("click", (event) => {
      if (swiped) {
        swiped = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.target === sheet) closeSheet();
    });

    figure.addEventListener("click", (event) => {
      if (swiped) return;
      const rect = figure.getBoundingClientRect();
      const x = event.clientX - rect.left;
      event.stopPropagation();
      sheetStep(x < rect.width / 2 ? -1 : 1);
    });

    sheet.addEventListener("pointerdown", (event) => {
      if (event.target.closest("button")) return;
      if (event.pointerType !== "mouse") {
        try {
          sheet.setPointerCapture(event.pointerId);
        } catch (_) {
          /* ignore */
        }
      }
      gestureStart(event.clientX, event.clientY);
    });
    sheet.addEventListener("pointerup", (event) => {
      if (event.target.closest("button")) return;
      gestureEnd(event.clientX, event.clientY);
    });
    sheet.addEventListener("pointercancel", () => {
      start = null;
    });
    sheet.addEventListener(
      "touchstart",
      (event) => {
        if (event.target.closest("button")) return;
        const touch = event.changedTouches[0];
        if (touch) gestureStart(touch.clientX, touch.clientY);
      },
      { passive: true }
    );
    sheet.addEventListener("touchend", (event) => {
      if (event.target.closest("button")) return;
      const touch = event.changedTouches[0];
      if (touch) gestureEnd(touch.clientX, touch.clientY);
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!sheet) return;
        sheet.classList.add("is-open");
        if (reduce || typeof figure.animate !== "function") return;
        const first = img.getBoundingClientRect();
        const last = figure.getBoundingClientRect();
        const { dx, dy, s } = centerDelta(first, last);
        figure.animate(
          [
            { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
            { transform: "none" },
          ],
          { duration: 560, easing: appleEase }
        );
      });
    });
    closeBtn.focus({ preventScroll: true });
  };

  document.addEventListener("keydown", (event) => {
    if (!sheet) return;
    if (event.key === "Escape") closeSheet();
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      sheetStep(-1);
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      sheetStep(1);
    }
  });

  const pendingCarousels = [];

  document.querySelectorAll("[data-carousel]").forEach((root) => {
    const slides = [...root.querySelectorAll(".shot-slide")];
    const dotsWrap = root.querySelector(".shot-dots");
    const prev = root.querySelector("[data-prev]");
    const next = root.querySelector("[data-next]");
    const frame = root.querySelector(".shot-frame");
    if (!slides.length || !dotsWrap) return;

    let index = Math.max(
      0,
      slides.findIndex((slide) => slide.classList.contains("is-active"))
    );
    let swiped = false;

    const dots = slides.map((_, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shot-dot";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-label", `${i + 1} / ${slides.length}`);
      btn.addEventListener("click", () => go(i));
      dotsWrap.append(btn);
      return btn;
    });

    const go = (i) => {
      index = (i + slides.length) % slides.length;
      slides.forEach((slide, n) => {
        const on = n === index;
        slide.classList.toggle("is-active", on);
        slide.setAttribute("aria-hidden", on ? "false" : "true");
      });
      dots.forEach((dot, n) => {
        dot.setAttribute("aria-selected", n === index ? "true" : "false");
      });
      return slides[index].querySelector("img");
    };

    const api = {
      getIndex: () => index,
      count: slides.length,
      go,
      imgAt: (i) => slides[(i + slides.length) % slides.length].querySelector("img"),
    };

    go(index);
    pendingCarousels.push(root);
    prev?.addEventListener("click", () => go(index - 1));
    next?.addEventListener("click", () => go(index + 1));

    root.addEventListener("keydown", (event) => {
      if (sheet) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        go(index - 1);
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        go(index + 1);
      }
    });

    if (frame) {
      let start = null;
      frame.addEventListener("pointerdown", (event) => {
        start = { x: event.clientX, y: event.clientY };
        swiped = false;
      });
      frame.addEventListener("pointerup", (event) => {
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        start = null;
        if (Math.hypot(dx, dy) > 12) swiped = true;
        if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy)) return;
        if (reduce) return;
        go(index + (dx < 0 ? 1 : -1));
      });
      frame.addEventListener("pointercancel", () => {
        start = null;
      });
      frame.addEventListener("click", (event) => {
        if (swiped) return;
        const img = event.target.closest("img");
        if (!img) return;
        openSheet(img, api);
      });
    }
  });

  // Home page screenshot rails: native scrolling, plus arrows, counter and zoom.
  document.querySelectorAll("[data-rail]").forEach((root) => {
    const rail = root.querySelector(".w-rail");
    const items = [...rail.children];
    const ui = root.querySelector(".w-rail-ui");
    const prev = ui.querySelector("[data-prev]");
    const next = ui.querySelector("[data-next]");
    const count = ui.querySelector(".w-count");
    let index = 0;

    const maxLeft = () => rail.scrollWidth - rail.clientWidth;
    const leftFor = (item) => {
      const style = getComputedStyle(item);
      const left = style.scrollSnapAlign.includes("center")
        ? item.offsetLeft + item.offsetWidth / 2 - rail.clientWidth / 2
        : item.offsetLeft - items[0].offsetLeft;
      return Math.max(0, Math.min(left, maxLeft()));
    };

    const show = () => {
      count.textContent = `${index + 1} / ${items.length}`;
      prev.disabled = rail.scrollLeft <= 2;
      next.disabled = rail.scrollLeft >= maxLeft() - 2;
    };

    const nearest = () => {
      if (rail.scrollLeft >= maxLeft() - 2) return items.length - 1;
      let best = 0;
      let distance = Infinity;
      items.forEach((item, i) => {
        const d = Math.abs(leftFor(item) - rail.scrollLeft);
        if (d < distance) {
          best = i;
          distance = d;
        }
      });
      return best;
    };

    const go = (i, behavior) => {
      index = (i + items.length) % items.length;
      rail.scrollTo({ left: leftFor(items[index]), behavior: behavior || (reduce ? "auto" : "smooth") });
      show();
    };

    // Arrows move by real scroll positions, so no click is wasted at the end.
    // While a scroll is still running, count from where it is heading.
    let heading = null;
    let settle = 0;
    ["pointerdown", "wheel", "touchstart"].forEach((type) => {
      rail.addEventListener(type, () => { heading = null; }, { passive: true });
    });
    rail.addEventListener("scroll", () => {
      clearTimeout(settle);
      settle = window.setTimeout(() => { heading = null; }, 150);
    }, { passive: true });

    const step = (delta) => {
      const from = heading ?? rail.scrollLeft;
      const lefts = items.map(leftFor);
      const i = delta > 0
        ? lefts.findIndex((left) => left > from + 2)
        : lefts.map((left) => left < from - 2).lastIndexOf(true);
      if (i < 0) return;
      heading = lefts[i];
      rail.scrollTo({ left: heading, behavior: reduce ? "auto" : "smooth" });
    };

    let queued = false;
    rail.addEventListener("scroll", () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!sheet) index = nearest();
        show();
      });
    }, { passive: true });

    prev.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    window.addEventListener("resize", show, { passive: true });

    const imgAt = (i) => items[(i + items.length) % items.length].querySelector("img");
    const api = {
      count: items.length,
      getIndex: () => index,
      go: (i) => {
        go(i, "auto");
        return imgAt(index);
      },
      imgAt,
    };
    items.forEach((item, i) => {
      item.querySelector("button").addEventListener("click", () => {
        index = i;
        openSheet(imgAt(i), api);
      });
    });

    ui.hidden = false;
    show();
  });

  const finishBoot = () => {
    pendingCarousels.forEach((root) => root.classList.add("is-ready"));
    scrollToHashOrTop();
    requestAnimationFrame(() => {
      scrollToHashOrTop();
      document.documentElement.classList.remove("is-booting");
      document.documentElement.style.removeProperty("overflow");
      requestAnimationFrame(() => {
        scrollToHashOrTop();
        pinTop = false;
        document.documentElement.classList.add("is-scroll-ready");
      });
    });
  };

  if (document.readyState === "complete") requestAnimationFrame(finishBoot);
  else window.addEventListener("load", finishBoot, { once: true });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) return;
    scrollToHashOrTop();
  });

  const nodes = document.querySelectorAll("[data-reveal]");
  if (!nodes.length) return;

  if (reduce || !("IntersectionObserver" in window)) {
    nodes.forEach((el) => el.classList.add("is-in"));
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in");
        io.unobserve(entry.target);
      });
    },
    { threshold: 0.14, rootMargin: "0px 0px -8% 0px" }
  );

  nodes.forEach((el) => io.observe(el));
})();
