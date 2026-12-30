const scenes = [
  ["admin", "관리자", "그룹 배정", "같은 그룹에 배정할 교사와 학생을 선택합니다."],
  ["teacher", "교사", "성적 추이", "담당 학생의 학기별 성적을 살펴보고 상담할 지점을 찾습니다."],
  [
    "evidence",
    "교사",
    "세특과 탐구 연결",
    "탐구 그래프와 근거 위키에서 세특과 학생 질문의 공통어, 활동을 연결할 근거를 살핍니다.",
  ],
  [
    "student",
    "학생",
    "포트폴리오 질문 비교",
    "서로 다른 학년도에 쓴 질문을 나란히 놓고 관심사가 어떻게 달라졌는지 살펴봅니다.",
  ],
];

export function renderGallery() {
  const steps = scenes
    .map(
      ([key, role, title, summary], index) => `
    <button data-scene="${key}" data-summary="${summary}" aria-pressed="${index === 0}">
      <small>0${index + 1}　${role}</small>
      <strong>${title}</strong>
    </button>`,
    )
    .join("");

  return /* HTML */ `<!doctype html>
    <html lang="ko">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta
          http-equiv="Content-Security-Policy"
          content="default-src 'none'; img-src file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
        />
        <title>TRACE · 가상 학교 시연</title>
        <style>
          * {
            box-sizing: border-box;
          }
          body {
            margin: 0;
            background: #f7f9f7;
            color: #153c3c;
            font:
              15px/1.5 system-ui,
              "Apple SD Gothic Neo",
              "Malgun Gothic",
              sans-serif;
            word-break: keep-all;
            overflow-wrap: anywhere;
          }
          main {
            max-width: 1480px;
            height: 100dvh;
            margin: auto;
            padding: clamp(12px, 2vw, 30px);
            display: flex;
            flex-direction: column;
            gap: 14px;
          }
          header,
          .toolbar,
          .controls,
          .devices {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
          }
          header,
          .toolbar {
            justify-content: space-between;
          }
          h1,
          p {
            margin: 0;
          }
          h1 {
            font-size: 18px;
            letter-spacing: -0.03em;
          }
          h1 span {
            color: #08665b;
            font-size: 22px;
            letter-spacing: 0.09em;
            margin-right: 10px;
          }
          header p {
            color: #4b6864;
            font-size: 13px;
          }
          nav {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 8px;
          }
          button,
          a {
            background: white;
            color: inherit;
            font: inherit;
            font-size: 14px;
            font-weight: 650;
            text-decoration: none;
            border: 1px solid #cbdad5;
            border-radius: 9px;
            padding: 9px 14px;
            cursor: pointer;
          }
          button:hover,
          a:hover {
            background: #e5efeb;
          }
          :focus-visible {
            outline: 3px solid #206fb8;
            outline-offset: 2px;
          }
          button[aria-pressed="true"] {
            color: #fff;
            background: #105851;
            border-color: #105851;
          }
          nav button {
            padding: 11px 18px;
            text-align: left;
            font-size: 17px;
          }
          small {
            display: block;
            font-size: 12px;
            letter-spacing: 0.05em;
            color: #56716e;
          }
          [aria-pressed="true"] small {
            color: #ace5ce;
          }
          .toolbar p {
            flex: 1 1 20em;
          }
          .devices {
            gap: 0;
            background: #e4ede9;
            border-radius: 10px;
            padding: 3px;
          }
          :where(.devices) button {
            padding-block: 6px;
            background: transparent;
            border-color: transparent;
          }
          .devices button:hover {
            text-decoration: underline;
          }
          #frame {
            flex: 1;
            min-height: 45vh;
            overflow: auto;
            background: #e4ece9;
            border: 1px solid #cbdad5;
            border-radius: 12px;
            padding: 12px;
          }
          img {
            display: block;
            max-width: 100%;
            margin: auto;
            border-radius: 6px;
            box-shadow: 0 3px 12px #143a3617;
          }
          #frame.zoomed img {
            max-width: none;
          }
          footer {
            color: #4b6864;
            font-size: 13px;
            text-align: center;
          }
          @media (max-width: 760px) {
            main {
              gap: 10px;
            }
            nav {
              grid-template-columns: repeat(2, minmax(0, 1fr));
              gap: 6px;
            }
            nav button {
              padding: 8px 10px;
              font-size: 15px;
            }
            header {
              gap: 2px;
            }
            .toolbar p {
              flex-basis: 100%;
              font-size: 14px;
            }
            .controls {
              gap: 5px;
              width: 100%;
            }
            .controls button,
            a {
              padding-inline: 9px;
              font-size: 13px;
            }
            .devices {
              margin-right: auto;
            }
            #frame {
              padding: 5px;
            }
          }
        </style>
      </head>
      <body>
        <main>
          <header>
            <h1><span>TRACE</span>가상 학교 시연</h1>
            <p>오프라인 전용 · 가상 자료로 촬영한 화면입니다. 캡처 속 버튼은 작동하지 않습니다.</p>
          </header>
          <nav aria-label="시연 순서">${steps}</nav>
          <div class="toolbar">
            <p id="summary" aria-live="polite"></p>
            <div class="controls">
              <div class="devices" role="group" aria-label="화면 크기">
                <button data-device="desktop" aria-pressed="true">PC</button>
                <button data-device="mobile" aria-pressed="false">모바일</button>
              </div>
              <button id="zoom">확대</button>
              <a id="original" target="_blank" rel="noopener" title="새 탭에서 원본 보기"
                >원본 보기 ↗</a
              >
            </div>
          </div>
          <section id="frame" aria-label="시연 화면" tabindex="0">
            <img id="capture" alt="" />
          </section>
          <footer>← → 또는 숫자 1–4로 화면 이동 · 스크롤로 아래 내용 보기 · Esc로 확대 해제</footer>
        </main>
        <script>
          const steps = Array.from(document.querySelectorAll("[data-scene]"));
          const devices = Array.from(document.querySelectorAll("[data-device]"));
          const frame = document.getElementById("frame");
          const capture = document.getElementById("capture");
          const zoom = document.getElementById("zoom");
          let scene = steps[0];
          let device = devices[0];

          function setZoom(on) {
            const offset = frame.scrollTop / (capture.clientWidth || 1);
            frame.classList.toggle("zoomed", on);
            if (on) capture.width = Math.round(capture.naturalWidth * 1.5);
            else capture.removeAttribute("width");
            frame.scrollTop = offset * capture.clientWidth;
            zoom.textContent = on ? "폭 맞춤" : "확대";
          }

          function show(step, size) {
            scene = step;
            device = size;
            for (const item of steps) item.setAttribute("aria-pressed", item === step);
            for (const item of devices) item.setAttribute("aria-pressed", item === size);
            document.getElementById("summary").textContent = step.dataset.summary;
            if (location.protocol !== "file:") {
              capture.alt = "시연 폴더의 index.html을 로컬에서 열어 주세요.";
              zoom.disabled = true;
              return;
            }
            const file = step.dataset.scene + "-" + size.dataset.device + ".png";
            document.getElementById("original").href = file;
            setZoom(false);
            zoom.disabled = true;
            capture.alt = [
              step.firstElementChild.textContent,
              step.lastElementChild.textContent,
              size.textContent,
            ].join(" · ");
            capture.src = file;
            frame.scrollTo(0, 0);
          }

          capture.onload = () => {
            zoom.disabled = false;
          };
          capture.onerror = () => {
            capture.alt =
              "같은 폴더에 " + capture.getAttribute("src") + " 파일이 있는지 확인해 주세요.";
          };
          for (const step of steps) step.onclick = () => show(step, device);
          for (const size of devices) size.onclick = () => show(scene, size);
          zoom.onclick = () => setZoom(!frame.classList.contains("zoomed"));
          document.addEventListener("keydown", (event) => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            if (event.key === "Escape") setZoom(false);
            const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (delta && event.target === frame && frame.scrollWidth > frame.clientWidth) return;
            if (!delta && !/^[1-4]$/.test(event.key)) return;
            event.preventDefault();
            const index = delta
              ? (steps.indexOf(scene) + delta + steps.length) % steps.length
              : Number(event.key) - 1;
            show(steps[index], device);
            scene.focus();
          });
          show(scene, device);
        </script>
      </body>
    </html>`;
}
