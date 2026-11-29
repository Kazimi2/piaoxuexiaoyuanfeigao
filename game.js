(() => {
  "use strict";

  const canvas = document.getElementById("world");
  const ctx = canvas.getContext("2d");
  const modalBackdrop = document.getElementById("modal-backdrop");
  const modal = document.getElementById("activity-modal");
  const prompt = document.getElementById("interaction-prompt");
  const toast = document.getElementById("toast");
  const activities = [
    { id: "hotpot", name: "围炉暖锅", icon: "🍲", x: 365, y: 330, kind: "hotpot", tag: "暖意小馆" },
    { id: "curling", name: "冰上冰壶", icon: "🥌", x: 1110, y: 300, kind: "curling", tag: "冰壶场" },
    { id: "archery", name: "雪地射箭", icon: "🏹", x: 1275, y: 600, kind: "archery", tag: "练习靶场" },
    { id: "fishing", name: "湖边垂钓", icon: "🎣", x: 720, y: 360, kind: "fishing", tag: "冰湖边" },
    { id: "gomoku", name: "亭中五子棋", icon: "⚫", x: 830, y: 740, kind: "gomoku", tag: "听雪亭" },
    { id: "snowman", name: "堆个雪人", icon: "⛄", x: 390, y: 690, kind: "snowman", tag: "雪人工作台" },
    { id: "calligraphy", name: "雪窗写字", icon: "🖌️", x: 695, y: 800, kind: "calligraphy", tag: "书香小屋" },
    { id: "lantern", name: "冰灯点亮", icon: "🏮", x: 560, y: 645, kind: "lantern", tag: "冰灯廊" },
    { id: "touhu", name: "投壶纳福", icon: "🏺", x: 1060, y: 760, kind: "touhu", tag: "庭院投壶" },
    { id: "carving", name: "冰雕打磨", icon: "🧊", x: 950, y: 640, kind: "carving", tag: "冰雕小摊" },
    { id: "snowdraw", name: "雪地画画", icon: "✏️", x: 260, y: 500, kind: "snowdraw", tag: "雪地画布" },
    { id: "feed", name: "给锦鲤喂食", icon: "🐟", x: 815, y: 440, kind: "feed", tag: "池边小径" }
  ];
  const world = { width: 1600, height: 1000 };
  const player = { x: 800, y: 610, facing: 1, moving: false, walkTime: 0 };
  const keys = new Set();
  const snow = Array.from({ length: 118 }, (_, i) => ({
    x: (i * 193.7 + 37) % 1600,
    y: (i * 317.3 + 91) % 1000,
    r: 0.7 + (i % 5) * 0.28,
    speed: 13 + (i % 9) * 3,
    sway: (i % 6) * 0.19
  }));
  let viewWidth = 1280;
  let viewHeight = 720;
  let pixelRatio = 1;
  let activeActivity = null;
  let activeCleanup = null;
  let nearestActivity = null;
  let lastFrame = 0;
  let toastTimer = 0;
  let audioEnabled = false;
  let audioContext = null;
  let clickTarget = null;

  let saved = { coins: 0, completed: [], best: {}, claimed: false };
  try {
    const raw = localStorage.getItem("piaoxue-xiaoyuan-save-v1");
    if (raw) {
      const parsed = JSON.parse(raw);
      saved = {
        coins: Number.isFinite(parsed.coins) ? Math.max(0, parsed.coins) : 0,
        completed: Array.isArray(parsed.completed) ? parsed.completed.filter(id => activities.some(a => a.id === id)) : [],
        best: parsed.best && typeof parsed.best === "object" ? parsed.best : {},
        claimed: parsed.claimed === true
      };
    }
  } catch (error) {
    console.warn("无法读取本地游戏进度，将从新游戏开始。", error);
  }

  function persist() {
    try {
      localStorage.setItem("piaoxue-xiaoyuan-save-v1", JSON.stringify(saved));
    } catch (error) {
      console.warn("无法保存游戏进度。", error);
      showToast("进度暂时无法保存在这台设备上");
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    viewWidth = rect.width;
    viewHeight = rect.height;
    canvas.width = Math.max(1, Math.round(viewWidth * pixelRatio));
    canvas.height = Math.max(1, Math.round(viewHeight * pixelRatio));
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function cameraOffset() {
    return {
      x: clamp(player.x - viewWidth / 2, 0, world.width - viewWidth),
      y: clamp(player.y - viewHeight / 2, 0, world.height - viewHeight)
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function roundedRect(target, x, y, width, height, radius) {
    target.beginPath();
    target.roundRect(x, y, width, height, radius);
  }

  function drawWorld(time, dt) {
    const camera = cameraOffset();
    ctx.clearRect(0, 0, viewWidth, viewHeight);
    ctx.save();
    ctx.translate(-camera.x, -camera.y);

    ctx.fillStyle = "#dce9e4";
    ctx.fillRect(camera.x, camera.y, viewWidth, viewHeight);
    ctx.fillStyle = "#e9f0e9";
    ctx.beginPath();
    ctx.ellipse(800, 505, 750, 540, 0, 0, Math.PI * 2);
    ctx.fill();

    drawSnowGround();
    drawPath();
    drawPond(time);
    drawBuildings();
    drawTrees();
    drawStations(time);
    drawPlayer(time);
    drawAmbientSnow(time, dt, camera);
    ctx.restore();

    const near = activities
      .map(item => ({ item, distance: Math.hypot(item.x - player.x, item.y - player.y) }))
      .filter(entry => entry.distance < 96)
      .sort((a, b) => a.distance - b.distance)[0];
    nearestActivity = near ? near.item : null;
    prompt.classList.toggle("visible", !!nearestActivity && !activeActivity);
    if (nearestActivity) {
      document.getElementById("prompt-label").textContent = `去${nearestActivity.tag}`;
      document.getElementById("hint-text").textContent = `${nearestActivity.icon} ${nearestActivity.tag}就在附近`;
    } else {
      document.getElementById("hint-text").textContent = clickTarget ? "沿着雪路慢慢走过去" : "跟着雪路去逛逛吧";
    }
  }

  function drawSnowGround() {
    ctx.save();
    ctx.fillStyle = "#eff3e9";
    ctx.beginPath();
    ctx.ellipse(800, 500, 717, 510, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 180; i++) {
      const x = 95 + (i * 127.3) % 1410;
      const y = 55 + (i * 211.7) % 890;
      const r = 1.4 + (i % 3) * .75;
      ctx.fillStyle = i % 4 === 0 ? "#dce9e2" : "#f9faf3";
      ctx.beginPath();
      ctx.ellipse(x, y, r * 2.4, r, -.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = "#d9e3dc";
    ctx.lineWidth = 3;
    ctx.setLineDash([2, 12]);
    ctx.beginPath();
    ctx.ellipse(800, 500, 700, 492, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawPath() {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#d6e2d9";
    ctx.lineWidth = 74;
    ctx.beginPath();
    ctx.moveTo(190, 545);
    ctx.bezierCurveTo(300, 555, 330, 405, 430, 416);
    ctx.bezierCurveTo(545, 430, 600, 486, 709, 444);
    ctx.bezierCurveTo(845, 391, 856, 329, 974, 337);
    ctx.bezierCurveTo(1116, 346, 1196, 415, 1305, 481);
    ctx.bezierCurveTo(1405, 544, 1394, 669, 1260, 713);
    ctx.bezierCurveTo(1116, 762, 1000, 714, 898, 747);
    ctx.bezierCurveTo(800, 779, 739, 841, 628, 836);
    ctx.stroke();

    ctx.strokeStyle = "#edf1e8";
    ctx.lineWidth = 61;
    ctx.beginPath();
    ctx.moveTo(190, 545);
    ctx.bezierCurveTo(300, 555, 330, 405, 430, 416);
    ctx.bezierCurveTo(545, 430, 600, 486, 709, 444);
    ctx.bezierCurveTo(845, 391, 856, 329, 974, 337);
    ctx.bezierCurveTo(1116, 346, 1196, 415, 1305, 481);
    ctx.bezierCurveTo(1405, 544, 1394, 669, 1260, 713);
    ctx.bezierCurveTo(1116, 762, 1000, 714, 898, 747);
    ctx.bezierCurveTo(800, 779, 739, 841, 628, 836);
    ctx.stroke();

    ctx.strokeStyle = "#ffffff9c";
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 15]);
    ctx.beginPath();
    ctx.moveTo(190, 545);
    ctx.bezierCurveTo(300, 555, 330, 405, 430, 416);
    ctx.bezierCurveTo(545, 430, 600, 486, 709, 444);
    ctx.bezierCurveTo(845, 391, 856, 329, 974, 337);
    ctx.bezierCurveTo(1116, 346, 1196, 415, 1305, 481);
    ctx.bezierCurveTo(1405, 544, 1394, 669, 1260, 713);
    ctx.bezierCurveTo(1116, 762, 1000, 714, 898, 747);
    ctx.bezierCurveTo(800, 779, 739, 841, 628, 836);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawPond(time) {
    ctx.save();
    ctx.fillStyle = "#cfddd7";
    ctx.beginPath();
    ctx.ellipse(770, 425, 202, 141, -.16, 0, Math.PI * 2);
    ctx.fill();
    const water = ctx.createLinearGradient(625, 342, 903, 516);
    water.addColorStop(0, "#abc9c8");
    water.addColorStop(.52, "#c8ddda");
    water.addColorStop(1, "#9dbab9");
    ctx.fillStyle = water;
    ctx.beginPath();
    ctx.ellipse(770, 416, 190, 130, -.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f4f4e9";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(770, 416, 190, 130, -.16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#ffffff6b";
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const y = 364 + i * 19;
      ctx.beginPath();
      ctx.ellipse(760 + Math.sin(time / 1600 + i) * 7, y, 34 + (i % 3) * 12, 3, -.12, .12, Math.PI - .12);
      ctx.stroke();
    }
    ctx.fillStyle = "#7fa7a1";
    ctx.font = "12px serif";
    ctx.textAlign = "center";
    ctx.fillText("听雪池", 770, 265);
    ctx.restore();
  }

  function drawHouse(x, y, width, height, roof, wall, label, chimney) {
    ctx.save();
    ctx.fillStyle = "#bdc9bd";
    ctx.beginPath();
    ctx.ellipse(x + width * .52, y + height * .77, width * .65, 17, 0, 0, Math.PI * 2);
    ctx.fill();
    if (chimney) {
      ctx.fillStyle = "#879c94";
      ctx.fillRect(x + width * .68, y - 28, 19, 38);
      ctx.fillStyle = "#718981";
      ctx.fillRect(x + width * .65, y - 31, 25, 7);
    }
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.moveTo(x + 10, y + height * .28);
    ctx.lineTo(x + width - 10, y + height * .28);
    ctx.lineTo(x + width - 10, y + height * .72);
    ctx.lineTo(x + 10, y + height * .72);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(x - 11, y + height * .33);
    ctx.lineTo(x + width * .5, y - 8);
    ctx.lineTo(x + width + 10, y + height * .33);
    ctx.lineTo(x + width, y + height * .41);
    ctx.lineTo(x + width * .5, y + height * .08);
    ctx.lineTo(x, y + height * .41);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f6f5ea";
    ctx.beginPath();
    ctx.moveTo(x - 13, y + height * .32);
    ctx.lineTo(x + width * .5, y - 10);
    ctx.lineTo(x + width + 13, y + height * .32);
    ctx.lineTo(x + width + 5, y + height * .35);
    ctx.lineTo(x + width * .5, y + 3);
    ctx.lineTo(x - 5, y + height * .35);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#d6e8df";
    roundedRect(ctx, x + width * .17, y + height * .42, width * .18, height * .16, 5);
    ctx.fill();
    roundedRect(ctx, x + width * .65, y + height * .42, width * .18, height * .16, 5);
    ctx.fill();
    ctx.strokeStyle = "#fbf5dc";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + width * .26, y + height * .42);
    ctx.lineTo(x + width * .26, y + height * .58);
    ctx.moveTo(x + width * .74, y + height * .42);
    ctx.lineTo(x + width * .74, y + height * .58);
    ctx.stroke();
    ctx.fillStyle = "#859b90";
    ctx.beginPath();
    ctx.moveTo(x + width * .42, y + height * .72);
    ctx.lineTo(x + width * .42, y + height * .49);
    ctx.quadraticCurveTo(x + width * .5, y + height * .39, x + width * .58, y + height * .49);
    ctx.lineTo(x + width * .58, y + height * .72);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = "#718a82";
    ctx.font = "11px 'Microsoft YaHei', sans-serif";
    ctx.fillText(label, x + width / 2, y + height + 19);
    ctx.restore();
  }

  function drawBuildings() {
    drawHouse(270, 230, 184, 145, "#809a8f", "#cfbda5", "暖意小馆", true);
    drawHouse(720, 690, 180, 125, "#829a91", "#d5c6ae", "听雪亭", false);
    drawHouse(526, 845, 176, 115, "#82978c", "#e0d1b7", "雪窗书屋", true);
    ctx.save();
    ctx.fillStyle = "#d7e5df";
    roundedRect(ctx, 970, 238, 250, 178, 28);
    ctx.fill();
    ctx.strokeStyle = "#f8f6e8";
    ctx.lineWidth = 7;
    roundedRect(ctx, 978, 246, 234, 162, 25);
    ctx.stroke();
    ctx.strokeStyle = "#ffffff93";
    ctx.setLineDash([7, 9]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(1095, 325, 86, 54, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#77938c";
    ctx.font = "12px 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("冰壶场", 1095, 223);
    ctx.restore();
    drawArcheryTarget(1290, 575, .7);
    drawArcheryTarget(1365, 635, .52);
    drawArcheryTarget(1225, 650, .45);
  }

  function drawArcheryTarget(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#e9eee2";
    ctx.fillRect(-6, 0, 12, 90);
    const colors = ["#6e9290", "#f7f3df", "#c97f68", "#f7f3df", "#d6b66e"];
    colors.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 40 - i * 7.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawTree(x, y, size, tone) {
    ctx.save();
    ctx.fillStyle = "#c8d8d0";
    ctx.beginPath();
    ctx.ellipse(x + 5, y + 13, size * .72, size * .29, -.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8b9b8e";
    roundedRect(ctx, x - 5, y - size * .3, 10, size * .65, 5);
    ctx.fill();
    const greens = [tone, "#f5f5e9", "#a9bdb0"];
    for (let i = 0; i < 3; i++) {
      const radius = size * (.64 - i * .12);
      const top = y - size * (.68 + i * .34);
      ctx.fillStyle = greens[i];
      ctx.beginPath();
      ctx.moveTo(x, top - size * .45);
      ctx.lineTo(x - radius, top + size * .34);
      ctx.quadraticCurveTo(x - radius * .9, top + size * .47, x, top + size * .39);
      ctx.quadraticCurveTo(x + radius * .9, top + size * .47, x + radius, top + size * .34);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawTrees() {
    const trees = [
      [134, 220, 56, "#76948b"], [170, 335, 43, "#8aa194"], [184, 760, 53, "#78988d"],
      [280, 840, 41, "#8aa093"], [475, 185, 49, "#829c90"], [565, 280, 35, "#91a89b"],
      [628, 565, 39, "#8aa296"], [917, 160, 46, "#79958b"], [970, 180, 39, "#91a99c"],
      [1145, 175, 55, "#829b8f"], [1325, 270, 45, "#839b8f"], [1450, 360, 53, "#7f998e"],
      [1455, 765, 60, "#7c968a"], [1345, 844, 45, "#8aa195"], [1128, 866, 52, "#789388"],
      [950, 880, 39, "#96aa9e"], [430, 920, 44, "#849c91"], [350, 160, 35, "#9aaea1"],
      [1200, 205, 37, "#95aa9c"], [1390, 530, 34, "#8ba295"], [1025, 520, 32, "#94a99c"],
      [580, 930, 36, "#91a699"], [250, 320, 29, "#95aa9c"], [1435, 890, 33, "#8da397"]
    ];
    trees.forEach(tree => drawTree(...tree));
  }

  function drawStations(time) {
    activities.forEach((activity, index) => {
      const done = saved.completed.includes(activity.id);
      if (activity.id === "hotpot") {
        ctx.save();
        ctx.fillStyle = "#bdcbbf";
        ctx.beginPath();
        ctx.ellipse(activity.x, activity.y + 13, 69, 23, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#9c8365";
        roundedRect(ctx, activity.x - 56, activity.y - 17, 112, 33, 12);
        ctx.fill();
        ctx.fillStyle = "#dfd2b6";
        ctx.beginPath();
        ctx.ellipse(activity.x, activity.y - 17, 40, 16, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#c87854";
        ctx.beginPath();
        ctx.ellipse(activity.x, activity.y - 18, 30, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffffb5";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(activity.x - 8, activity.y - 40 - Math.sin(time / 400) * 3);
        ctx.bezierCurveTo(activity.x - 20, activity.y - 50, activity.x + 12, activity.y - 55, activity.x + 3, activity.y - 65);
        ctx.stroke();
        ctx.restore();
      } else if (activity.id === "snowman") {
        drawSnowman(activity.x, activity.y, 1, ["🧣", "🎩", "🥕"]);
      } else if (activity.id === "lantern") {
        for (let i = 0; i < 3; i++) {
          ctx.save();
          ctx.fillStyle = `rgba(230,194,122,${.22 + Math.sin(time / 420 + i) * .05})`;
          ctx.beginPath();
          ctx.arc(activity.x + i * 29 - 29, activity.y, 24, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#d6ae6e";
          roundedRect(ctx, activity.x + i * 29 - 7, activity.y - 12, 14, 24, 5);
          ctx.fill();
          ctx.restore();
        }
      } else if (activity.id === "carving") {
        ctx.save();
        ctx.fillStyle = "#b8d3ce";
        ctx.beginPath();
        ctx.moveTo(activity.x, activity.y - 28);
        ctx.lineTo(activity.x + 21, activity.y + 8);
        ctx.lineTo(activity.x - 18, activity.y + 8);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#f4f6e9";
        ctx.beginPath();
        ctx.moveTo(activity.x, activity.y - 46);
        ctx.lineTo(activity.x + 24, activity.y + 13);
        ctx.lineTo(activity.x - 24, activity.y + 13);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (activity.id === "fishing") {
        ctx.save();
        ctx.strokeStyle = "#78998e";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(activity.x - 38, activity.y + 20);
        ctx.lineTo(activity.x - 6, activity.y - 21);
        ctx.lineTo(activity.x + 10, activity.y - 28);
        ctx.stroke();
        ctx.strokeStyle = "#faf8e9";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(activity.x + 10, activity.y - 28);
        ctx.lineTo(activity.x + 26, activity.y + 29);
        ctx.stroke();
        ctx.restore();
      } else if (activity.id === "curling") {
        ctx.save();
        ctx.fillStyle = "#f6f4e8";
        ctx.beginPath();
        ctx.ellipse(activity.x, activity.y, 34, 20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#6e9d99";
        ctx.beginPath();
        ctx.arc(activity.x, activity.y, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (activity.id === "archery") {
        drawArcheryTarget(activity.x, activity.y + 2, .45);
      } else if (activity.id === "gomoku") {
        ctx.save();
        ctx.fillStyle = "#b89a6f";
        roundedRect(ctx, activity.x - 27, activity.y - 8, 54, 34, 7);
        ctx.fill();
        ctx.strokeStyle = "#f3ead4";
        ctx.lineWidth = 1;
        for (let j = -1; j <= 1; j++) {
          ctx.beginPath();
          ctx.moveTo(activity.x + j * 12, activity.y - 3);
          ctx.lineTo(activity.x + j * 12, activity.y + 21);
          ctx.moveTo(activity.x - 21, activity.y + j * 12 + 6);
          ctx.lineTo(activity.x + 21, activity.y + j * 12 + 6);
          ctx.stroke();
        }
        ctx.restore();
      } else if (activity.id === "touhu") {
        ctx.save();
        ctx.fillStyle = "#8a927c";
        ctx.fillRect(activity.x - 2, activity.y - 35, 4, 50);
        ctx.fillStyle = "#c19264";
        roundedRect(ctx, activity.x - 26, activity.y - 12, 19, 37, 6);
        ctx.fill();
        roundedRect(ctx, activity.x + 8, activity.y - 12, 19, 37, 6);
        ctx.fill();
        ctx.restore();
      } else if (activity.id === "snowdraw") {
        ctx.save();
        ctx.strokeStyle = "#aac3b6";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(activity.x, activity.y, 45, 28, -.16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#e3c184";
        ctx.font = "18px serif";
        ctx.textAlign = "center";
        ctx.fillText("✧", activity.x, activity.y + 5);
        ctx.restore();
      } else if (activity.id === "feed") {
        ctx.save();
        ctx.fillStyle = "#d0a467";
        ctx.beginPath();
        ctx.ellipse(activity.x, activity.y, 13, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#87aaa1";
        ctx.beginPath();
        ctx.ellipse(activity.x + 15, activity.y - 23, 9, 4, -.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const bob = Math.sin(time / 470 + index) * 2;
      ctx.save();
      ctx.textAlign = "center";
      ctx.font = "11px 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = "#6b8580";
      ctx.fillText(activity.tag, activity.x, activity.y - 57 + bob);
      if (done) {
        ctx.fillStyle = "#78a18d";
        ctx.font = "14px sans-serif";
        ctx.fillText("✓", activity.x + 37, activity.y - 57 + bob);
      }
      ctx.restore();
    });
  }

  function drawSnowman(x, y, scale, outfit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#b8cbc2";
    ctx.beginPath();
    ctx.ellipse(0, 14, 34, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fffdf2";
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -31, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#465955";
    ctx.beginPath();
    ctx.arc(-6, -34, 1.7, 0, Math.PI * 2);
    ctx.arc(6, -34, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d68b5e";
    ctx.beginPath();
    ctx.moveTo(-2, -29);
    ctx.lineTo(15, -26);
    ctx.lineTo(-2, -24);
    ctx.fill();
    ctx.fillStyle = "#886d57";
    ctx.beginPath();
    ctx.arc(0, -23, 7, .15, Math.PI - .15);
    ctx.stroke();
    ctx.fillStyle = "#718f88";
    ctx.fillRect(-24, -10, 48, 7);
    ctx.fillStyle = "#fff1c8";
    ctx.fillRect(-18, -11, 6, 9);
    ctx.fillStyle = "#59483a";
    ctx.fillRect(-13, -51, 26, 5);
    ctx.fillRect(-9, -70, 18, 20);
    ctx.restore();
  }

  function drawPlayer(time) {
    ctx.save();
    const walk = player.moving ? Math.sin(player.walkTime * 12) * 2 : 0;
    ctx.translate(player.x, player.y);
    ctx.fillStyle = "#a9bdb3";
    ctx.beginPath();
    ctx.ellipse(0, 13, 17, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#657d74";
    roundedRect(ctx, -10, -5 + walk, 8, 18, 4);
    ctx.fill();
    roundedRect(ctx, 2, -5 - walk, 8, 18, 4);
    ctx.fill();
    ctx.fillStyle = "#769991";
    ctx.beginPath();
    ctx.ellipse(0, -7, 16, 19, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e7d5b9";
    ctx.beginPath();
    ctx.arc(0, -24, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#5b5146";
    ctx.beginPath();
    ctx.arc(0, -28, 13, Math.PI, Math.PI * 2);
    ctx.lineTo(13, -24);
    ctx.lineTo(-13, -24);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#b67058";
    ctx.beginPath();
    ctx.ellipse(0, -11, 17, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#374b49";
    ctx.beginPath();
    ctx.arc(player.facing * 4, -24, 1.4, 0, Math.PI * 2);
    ctx.fill();
    if (nearestActivity && Math.hypot(nearestActivity.x - player.x, nearestActivity.y - player.y) < 70) {
      ctx.fillStyle = "#d7b76f";
      ctx.font = "14px serif";
      ctx.textAlign = "center";
      ctx.fillText("✦", 0, -54 - Math.sin(time / 190) * 2);
    }
    ctx.restore();
  }

  function drawAmbientSnow(time, dt, camera) {
    snow.forEach((flake, index) => {
      flake.y += flake.speed * dt;
      flake.x += Math.sin(time / 1200 + index * .7) * flake.sway * dt;
      if (flake.y > camera.y + viewHeight + 10) flake.y = camera.y - 10;
      if (flake.x < camera.x - 10) flake.x = camera.x + viewWidth + 10;
      if (flake.x > camera.x + viewWidth + 10) flake.x = camera.x - 10;
      if (flake.x < camera.x - 20 || flake.x > camera.x + viewWidth + 20) return;
      ctx.fillStyle = `rgba(255,255,255,${.46 + (index % 4) * .1})`;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function frame(time) {
    const dt = Math.min((time - lastFrame) / 1000 || 0, .05);
    lastFrame = time;
    updatePlayer(dt);
    drawWorld(time, dt);
    requestAnimationFrame(frame);
  }

  function updatePlayer(dt) {
    if (activeActivity) return;
    let dx = 0;
    let dy = 0;
    if (keys.has("w") || keys.has("arrowup")) dy -= 1;
    if (keys.has("s") || keys.has("arrowdown")) dy += 1;
    if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
    if (keys.has("d") || keys.has("arrowright")) dx += 1;
    if (clickTarget && Math.hypot(clickTarget.x - player.x, clickTarget.y - player.y) > 12) {
      const length = Math.hypot(clickTarget.x - player.x, clickTarget.y - player.y);
      dx += (clickTarget.x - player.x) / length;
      dy += (clickTarget.y - player.y) / length;
    } else if (clickTarget) {
      clickTarget = null;
    }
    const moving = dx !== 0 || dy !== 0;
    player.moving = moving;
    if (moving) {
      const length = Math.hypot(dx, dy) || 1;
      dx /= length;
      dy /= length;
      const speed = 180;
      player.x = clamp(player.x + dx * speed * dt, 85, world.width - 85);
      player.y = clamp(player.y + dy * speed * dt, 100, world.height - 70);
      player.walkTime += dt;
      if (Math.abs(dx) > .05) player.facing = Math.sign(dx);
    }
  }

  function updateHud() {
    document.getElementById("coin-count").textContent = String(saved.coins);
    const progress = Math.min(saved.completed.length, 4);
    document.getElementById("quest-progress").textContent = `${progress} / 4`;
    document.getElementById("quest-bar").style.width = `${progress * 25}%`;
    const reward = document.getElementById("reward-status");
    if (saved.claimed) {
      reward.textContent = "已领取";
      reward.className = "reward-status claimed";
    } else if (saved.completed.length >= 4) {
      reward.textContent = "领取礼物";
      reward.className = "reward-status ready";
    } else {
      reward.textContent = "待领取";
      reward.className = "reward-status";
    }
    const list = document.getElementById("activity-list");
    list.innerHTML = activities.map(item => {
      const done = saved.completed.includes(item.id);
      return `<button class="activity-chip${done ? " done" : ""}" data-activity="${item.id}" title="前往${item.tag}"><span class="chip-icon">${item.icon}</span><span class="chip-name">${item.name}</span>${done ? '<span class="chip-check">✓</span>' : ""}</button>`;
    }).join("");
    list.querySelectorAll("[data-activity]").forEach(button => button.addEventListener("click", () => travelTo(button.dataset.activity)));
  }

  function updateClock() {
    const now = new Date();
    const minutes = 28 + Math.floor(now.getMinutes() / 4);
    const normalized = minutes % 60;
    const hour = (15 + Math.floor(minutes / 60)) % 24;
    document.getElementById("clock").textContent = `${String(hour).padStart(2, "0")}:${String(normalized).padStart(2, "0")}`;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2300);
  }

  function playSound(frequency = 640) {
    if (!audioEnabled) return;
    try {
      audioContext ||= new AudioContext();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.055, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .13);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + .14);
    } catch (error) {
      console.warn("当前浏览器无法播放音效。", error);
      audioEnabled = false;
    }
  }

  function travelTo(id) {
    const target = activities.find(item => item.id === id);
    if (!target) return;
    clickTarget = { x: target.x - 38, y: target.y + 58 };
    showToast(`沿着雪路前往${target.tag}`);
  }

  function openActivity(activity) {
    if (!activity) return;
    activeActivity = activity;
    clickTarget = null;
    prompt.classList.remove("visible");
    modalBackdrop.hidden = false;
    renderActivity(activity);
    const close = modal.querySelector("[data-close]");
    if (close) close.addEventListener("click", closeActivity);
    playSound(520);
  }

  function closeActivity() {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    modalBackdrop.hidden = true;
    modal.innerHTML = "";
    activeActivity = null;
  }

  function finishActivity(activity, coins, message) {
    if (activeActivity?.id !== activity.id) return;
    const firstTime = !saved.completed.includes(activity.id);
    if (firstTime) saved.completed.push(activity.id);
    const award = firstTime ? coins : Math.ceil(coins * .35);
    saved.coins += award;
    persist();
    updateHud();
    playSound(720);
    closeActivity();
    showToast(firstTime ? `${message}  雪花币 +${award}` : `又玩了一次，雪花币 +${award}`);
  }

  function modalLayout(activity, subtitle, body) {
    modal.innerHTML = `
      <header class="modal-head">
        <div><div class="card-eyebrow">${activity.tag} · 冬日小游戏</div><h2 id="modal-title">${activity.icon} ${activity.name}</h2><p>${subtitle}</p></div>
        <button class="close-button" data-close aria-label="关闭">×</button>
      </header>
      <div class="modal-body">${body}</div>`;
    modal.querySelector("[data-close]").addEventListener("click", closeActivity);
  }

  function renderActivity(activity) {
    const renderers = {
      hotpot: renderHotpot,
      curling: renderCurling,
      archery: renderArchery,
      fishing: renderFishing,
      gomoku: renderGomoku,
      snowman: renderSnowman,
      calligraphy: renderCalligraphy,
      lantern: renderLantern,
      touhu: renderTouhu,
      carving: renderCarving,
      snowdraw: renderSnowdraw,
      feed: renderFeed
    };
    const renderer = renderers[activity.kind];
    if (renderer) renderer(activity);
  }

  function renderHotpot(activity) {
    const ingredients = [
      ["🥩", "羊肉卷"], ["🍄", "香菇"], ["🥬", "白菜"], ["🧈", "冻豆腐"],
      ["🌽", "玉米"], ["🥟", "小饺子"], ["🍠", "红薯"], ["🥚", "鹌鹑蛋"]
    ];
    modalLayout(activity, "照着暖锅菜单，挑选四样喜欢的食材。", `
      <div class="game-board" style="padding:18px;text-align:center">
        <div style="font-size:52px;line-height:1.15">🍲</div>
        <div style="margin-top:5px;color:#82948a;font-size:11px">今日菜单 · 山野暖锅</div>
        <div class="ingredient-grid">${ingredients.map(([icon, name], i) => `<button class="ingredient" data-ingredient="${i}"><span>${icon}</span><span>${name}</span></button>`).join("")}</div>
        <div class="modal-message" id="game-message">选好 4 样食材，就可以开锅啦。</div>
        <div class="button-row" style="justify-content:center"><button class="primary-button" id="serve-hotpot" disabled>端上暖锅</button></div>
      </div>`);
    const selected = new Set();
    const buttons = [...modal.querySelectorAll("[data-ingredient]")];
    const serve = document.getElementById("serve-hotpot");
    buttons.forEach(button => button.addEventListener("click", () => {
      const id = Number(button.dataset.ingredient);
      if (selected.has(id)) selected.delete(id);
      else if (selected.size < 4) selected.add(id);
      button.classList.toggle("selected", selected.has(id));
      serve.disabled = selected.size !== 4;
      document.getElementById("game-message").textContent = `已选 ${selected.size} / 4 样食材`;
    }));
    serve.addEventListener("click", () => finishActivity(activity, 24, "热气腾腾，大家围坐开饭！"));
  }

  function renderCurling(activity) {
    modalLayout(activity, "调整方向与力度，让冰壶停在圆心附近。你有三次机会。", `
      <div class="game-board curl-board">
        <div class="curl-lane"><div class="curl-house"></div><div class="curl-stone" id="curl-stone"></div></div>
      </div>
      <div class="range-row">方向 <input id="curl-angle" type="range" min="-22" max="22" value="0"><b id="curl-angle-label">0°</b></div>
      <div class="range-row">力度 <input id="curl-power" type="range" min="25" max="100" value="76"><b id="curl-power-label">76%</b></div>
      <div class="button-row"><span class="score-line">本轮得分 <b id="curl-score">0</b> · <span id="curl-turn">1 / 3</span></span><div class="right-buttons"><button class="primary-button" id="curl-launch">推出冰壶</button></div></div>
      <div class="modal-message" id="game-message">方向稍偏，力度适中，瞄准蓝色圆心。</div>`);
    const angle = document.getElementById("curl-angle");
    const power = document.getElementById("curl-power");
    const stone = document.getElementById("curl-stone");
    const launch = document.getElementById("curl-launch");
    let score = 0;
    let turn = 1;
    angle.addEventListener("input", () => { document.getElementById("curl-angle-label").textContent = `${angle.value}°`; });
    power.addEventListener("input", () => { document.getElementById("curl-power-label").textContent = `${power.value}%`; });
    launch.addEventListener("click", () => {
      launch.disabled = true;
      const target = clamp(26 + (Number(power.value) - 25) * 1.15, 25, 93);
      const offset = Number(angle.value) * .42;
      stone.style.left = `${target}%`;
      stone.style.top = `calc(50% + ${offset}px)`;
      const distance = Math.abs(88 - target) + Math.abs(offset) * .5;
      const points = distance < 8 ? 5 : distance < 17 ? 3 : distance < 30 ? 1 : 0;
      score += points;
      document.getElementById("curl-score").textContent = String(score);
      document.getElementById("game-message").textContent = points > 2 ? "漂亮！冰壶稳稳停在得分圈里。" : points ? "碰到得分圈啦，再控制一下力度。" : "差一点点，再来一次！";
      window.setTimeout(() => {
        if (turn >= 3) {
          const message = score >= 8 ? "冰壶高手，今天手感正好！" : "冰面有点滑，还是玩得很开心。";
          finishActivity(activity, 18 + score * 2, message);
          return;
        }
        turn++;
        document.getElementById("curl-turn").textContent = `${turn} / 3`;
        stone.style.left = "26px";
        stone.style.top = "50%";
        launch.disabled = false;
      }, 700);
    });
  }

  function renderArchery(activity) {
    modalLayout(activity, "点击靶面瞄准，连续射出三支箭。靶心越近，分数越高。", `
      <div class="game-board archery-board" id="archery-board">
        <div class="archery-score">箭数 <b id="arrow-count">0 / 3</b></div>
        <svg viewBox="0 0 220 220" aria-label="射箭靶">
          <circle cx="110" cy="110" r="103" fill="#739492"/><circle cx="110" cy="110" r="82" fill="#f7f4e4"/>
          <circle cx="110" cy="110" r="62" fill="#c77d66"/><circle cx="110" cy="110" r="42" fill="#f6f1dd"/>
          <circle cx="110" cy="110" r="22" fill="#d9b469"/><circle cx="110" cy="110" r="8" fill="#f6eed5"/>
        </svg>
      </div>
      <div class="button-row"><span class="score-line">环数 <b id="archery-score">0</b></span><div class="right-buttons"><button class="soft-button" id="archery-reset">重新瞄准</button></div></div>
      <div class="modal-message" id="game-message">点击靶面任意位置发射。</div>`);
    const board = document.getElementById("archery-board");
    const marks = [];
    let score = 0;
    board.addEventListener("click", event => {
      if (marks.length >= 3) return;
      const svgRect = board.querySelector("svg").getBoundingClientRect();
      const cx = svgRect.left + svgRect.width / 2;
      const cy = svgRect.top + svgRect.height / 2;
      const radius = svgRect.width / 2;
      const dx = (event.clientX - cx) / radius;
      const dy = (event.clientY - cy) / radius;
      const d = Math.hypot(dx, dy);
      const rings = d > .93 ? 0 : d > .75 ? 1 : d > .55 ? 3 : d > .37 ? 5 : d > .2 ? 8 : 10;
      score += rings;
      marks.push({ x: (event.clientX - svgRect.left) / svgRect.width * 220, y: (event.clientY - svgRect.top) / svgRect.height * 220 });
      board.querySelector("svg").insertAdjacentHTML("beforeend", marks.length ? `<circle cx="${marks[marks.length - 1].x}" cy="${marks[marks.length - 1].y}" r="5" fill="#405956" stroke="#fff9e9" stroke-width="2"/>` : "");
      document.getElementById("arrow-count").textContent = `${marks.length} / 3`;
      document.getElementById("archery-score").textContent = String(score);
      document.getElementById("game-message").textContent = rings >= 8 ? "正中靶心，漂亮的一箭！" : rings ? "好箭法，稳稳落在靶圈里。" : "箭落在雪地上了，再试试。";
      if (marks.length === 3) {
        window.setTimeout(() => finishActivity(activity, 16 + score, `三箭共 ${score} 环！`), 750);
      }
    });
    document.getElementById("archery-reset").addEventListener("click", () => {
      marks.length = 0;
      score = 0;
      board.querySelector("svg").querySelectorAll("circle:nth-of-type(n+7)").forEach(mark => mark.remove());
      document.getElementById("arrow-count").textContent = "0 / 3";
      document.getElementById("archery-score").textContent = "0";
      document.getElementById("game-message").textContent = "点击靶面任意位置发射。";
    });
  }

  function renderFishing(activity) {
    modalLayout(activity, "盯住浮漂，等它落进绿色的咬钩区时按下收竿。", `
      <div class="game-board fishing-game">
        <div class="fishing-pond"><div class="fishing-float" id="fishing-float"></div></div>
        <div class="fishing-bar"><span class="fishing-zone"></span><span class="fishing-marker" id="fishing-marker"></span></div>
      </div>
      <div class="button-row"><span class="score-line">收获 <b id="fish-score">0</b> 条 · <span id="fish-turn">第 1 / 3 竿</span></span><button class="primary-button" id="fish-catch">收竿</button></div>
      <div class="modal-message" id="game-message">水面有动静的时候，轻轻收竿。</div>`);
    let marker = 0;
    let direction = 1;
    let score = 0;
    let turn = 1;
    let stopped = false;
    const markerEl = document.getElementById("fishing-marker");
    const float = document.getElementById("fishing-float");
    const catchButton = document.getElementById("fish-catch");
    const timer = window.setInterval(() => {
      if (!modalBackdrop.hidden && activeActivity?.id === activity.id && !stopped) {
        marker += direction * .9;
        if (marker >= 94 || marker <= 1) direction *= -1;
        markerEl.style.left = `${marker}%`;
        float.style.left = `${20 + marker * .6}%`;
      }
    }, 24);
    catchButton.addEventListener("click", () => {
      if (stopped) return;
      stopped = true;
      const success = marker >= 38 && marker <= 61;
      if (success) score++;
      document.getElementById("fish-score").textContent = String(score);
      document.getElementById("game-message").textContent = success ? "收竿！一条银亮的小鱼上钩啦。" : "浮漂轻轻晃过，鱼儿溜走了。";
      catchButton.disabled = true;
      window.setTimeout(() => {
        if (turn >= 3) {
          window.clearInterval(timer);
          finishActivity(activity, 14 + score * 8, `今天钓到了 ${score} 条鱼！`);
          return;
        }
        turn++;
        document.getElementById("fish-turn").textContent = `第 ${turn} / 3 竿`;
        marker = 0;
        direction = 1;
        stopped = false;
        catchButton.disabled = false;
      }, 650);
    });
    activeCleanup = () => window.clearInterval(timer);
  }

  function renderGomoku(activity) {
    modalLayout(activity, "你执黑先行，和小院棋友来一盘五子棋。先连成五子的一方获胜。", `
      <div class="gomoku-board" id="gomoku-board"></div>
      <div class="button-row"><span class="score-line" id="gomoku-status">黑棋先行</span><button class="soft-button" id="gomoku-reset">重新开局</button></div>`);
    let board;
    let over;
    let userTurn;
    const grid = document.getElementById("gomoku-board");
    const status = document.getElementById("gomoku-status");

    function setup() {
      board = Array.from({ length: 9 }, () => Array(9).fill(0));
      over = false;
      userTurn = true;
      grid.innerHTML = "";
      for (let y = 0; y < 9; y++) {
        for (let x = 0; x < 9; x++) {
          const button = document.createElement("button");
          button.className = "gomoku-cell";
          button.setAttribute("aria-label", `第 ${y + 1} 行第 ${x + 1} 列`);
          button.dataset.x = String(x);
          button.dataset.y = String(y);
          button.addEventListener("click", () => play(x, y));
          grid.appendChild(button);
        }
      }
      status.textContent = "黑棋先行";
    }

    function hasFive(x, y, side) {
      const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
      return dirs.some(([dx, dy]) => {
        let count = 1;
        for (const sign of [-1, 1]) {
          let nx = x + dx * sign;
          let ny = y + dy * sign;
          while (nx >= 0 && nx < 9 && ny >= 0 && ny < 9 && board[ny][nx] === side) {
            count++;
            nx += dx * sign;
            ny += dy * sign;
          }
        }
        return count >= 5;
      });
    }

    function place(x, y, side) {
      board[y][x] = side;
      const cell = grid.querySelector(`[data-x="${x}"][data-y="${y}"]`);
      cell.innerHTML = `<span class="gomoku-piece${side === 2 ? " white" : ""}"></span>`;
      return hasFive(x, y, side);
    }

    function findMove() {
      const candidates = [];
      for (let y = 0; y < 9; y++) {
        for (let x = 0; x < 9; x++) {
          if (board[y][x] !== 0) continue;
          let neighbors = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (board[y + dy]?.[x + dx]) neighbors++;
            }
          }
          if (!neighbors && (x !== 4 || y !== 4)) continue;
          candidates.push({ x, y, weight: neighbors + Math.random() * .8 });
        }
      }
      for (const side of [2, 1]) {
        candidates.sort((a, b) => b.weight - a.weight);
        for (const candidate of candidates) {
          board[candidate.y][candidate.x] = side;
          const wins = hasFive(candidate.x, candidate.y, side);
          board[candidate.y][candidate.x] = 0;
          if (wins) return candidate;
        }
      }
      candidates.sort((a, b) => b.weight - a.weight);
      return candidates[0] || { x: 4, y: 4 };
    }

    function play(x, y) {
      if (over || !userTurn || board[y][x]) return;
      userTurn = false;
      if (place(x, y, 1)) {
        over = true;
        status.textContent = "五子连珠！你赢啦，棋逢对手。";
        window.setTimeout(() => finishActivity(activity, 34, "棋逢对手，黑棋获胜！"), 850);
        return;
      }
      status.textContent = "棋友思考中…";
      window.setTimeout(() => {
        if (activeActivity?.id !== activity.id || over) return;
        const move = findMove();
        const won = place(move.x, move.y, 2);
        if (won) {
          over = true;
          status.textContent = "白棋连成五子，再来一盘吧。";
          window.setTimeout(() => finishActivity(activity, 16, "一盘安静又认真的对弈。"), 850);
        } else {
          userTurn = true;
          status.textContent = "轮到你落子";
        }
      }, 420);
    }

    setup();
    document.getElementById("gomoku-reset").addEventListener("click", setup);
  }

  function renderSnowman(activity) {
    const options = [
      ["🧣", "红围巾"], ["🎩", "小礼帽"], ["🌸", "梅花枝"], ["🕶️", "圆墨镜"],
      ["🎀", "蝴蝶结"], ["🪄", "星星杖"], ["🍊", "橘子鼻"], ["✨", "亮晶晶"]
    ];
    let picked = new Set();
    modalLayout(activity, "给雪人挑几件冬日装扮，再给它拍张纪念照。", `
      <div class="game-board" style="min-height:145px;display:grid;place-items:center;position:relative">
        <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 80%,#dceae1,transparent 58%)"></div>
        <div id="snowman-preview" style="position:relative;transform:scale(1.7);margin:24px 0">${snowmanPreview(picked)}</div>
      </div>
      <div class="dress-options" style="margin-top:14px">${options.map(([icon, name], i) => `<button class="dress-option" data-dress="${i}"><span>${icon}</span>${name}</button>`).join("")}</div>
      <div class="button-row"><span class="score-line">选几样喜欢的装饰吧</span><button class="primary-button" id="dress-finish">拍张纪念照</button></div>`);
    modal.querySelectorAll("[data-dress]").forEach(button => button.addEventListener("click", () => {
      const id = Number(button.dataset.dress);
      if (picked.has(id)) picked.delete(id); else picked.add(id);
      button.classList.toggle("selected", picked.has(id));
      document.getElementById("snowman-preview").innerHTML = snowmanPreview(picked);
    }));
    document.getElementById("dress-finish").addEventListener("click", () => {
      if (!picked.size) {
        showToast("先选一件装饰，再和雪人合影吧");
        return;
      }
      finishActivity(activity, 20 + picked.size * 3, "咔嚓！小院里多了一张冬日合影。");
    });
  }

  function snowmanPreview(picked) {
    const ornaments = [...picked].map(id => ["🧣", "🎩", "🌸", "🕶️", "🎀", "🪄", "🍊", "✨"][id]).join(" ");
    return `<div style="font-size:65px;line-height:.9">⛄</div><div style="position:absolute;top:-19px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:17px">${ornaments}</div>`;
  }

  function renderCalligraphy(activity) {
    modalLayout(activity, "在雪笺上写一个「雪」字。尽情挥笔，写完后收下墨香小礼。", `
      <div class="game-board snow-draw-board"><canvas id="ink-canvas"></canvas></div>
      <div class="button-row"><span class="score-line">落笔 <b id="ink-strokes">0</b></span><div class="right-buttons"><button class="soft-button" id="ink-clear">重写</button><button class="primary-button" id="ink-finish">收笔</button></div></div>
      <div class="modal-message">按住鼠标在笺上书写，也可以自由发挥。</div>`);
    const inkCanvas = document.getElementById("ink-canvas");
    const inkCtx = inkCanvas.getContext("2d");
    setupDrawCanvas(inkCanvas, inkCtx, "#668778", 5);
    let strokes = 0;
    let drawing = false;
    inkCanvas.addEventListener("pointerdown", event => {
      drawing = true;
      strokes++;
      inkCanvas.setPointerCapture(event.pointerId);
      inkCtx.beginPath();
      const pos = pointerPosition(inkCanvas, event);
      inkCtx.moveTo(pos.x, pos.y);
      document.getElementById("ink-strokes").textContent = String(strokes);
    });
    inkCanvas.addEventListener("pointermove", event => {
      if (!drawing) return;
      const pos = pointerPosition(inkCanvas, event);
      inkCtx.lineTo(pos.x, pos.y);
      inkCtx.stroke();
    });
    inkCanvas.addEventListener("pointerup", () => { drawing = false; });
    inkCanvas.addEventListener("pointercancel", () => { drawing = false; });
    document.getElementById("ink-clear").addEventListener("click", () => {
      inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
      strokes = 0;
      document.getElementById("ink-strokes").textContent = "0";
    });
    document.getElementById("ink-finish").addEventListener("click", () => {
      if (!strokes) {
        showToast("先在雪笺上留下几笔墨迹吧");
        return;
      }
      finishActivity(activity, Math.min(34, 15 + strokes * 2), "落笔有神，雪笺留香。");
    });
  }

  function setupDrawCanvas(drawCanvas, drawContext, color, lineWidth) {
    const rect = drawCanvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    drawCanvas.width = Math.max(1, Math.round(rect.width * ratio));
    drawCanvas.height = Math.max(1, Math.round(rect.height * ratio));
    drawContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawContext.lineCap = "round";
    drawContext.lineJoin = "round";
    drawContext.lineWidth = lineWidth;
    drawContext.strokeStyle = color;
    drawContext.fillStyle = color;
  }

  function pointerPosition(target, event) {
    const rect = target.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function renderLantern(activity) {
    modalLayout(activity, "把九盏冰灯都点亮，让小院的夜晚暖起来。", `
      <div class="game-board"><div class="lantern-grid" id="lantern-grid">${Array.from({ length: 9 }, (_, i) => `<button class="lantern-tile" data-lantern="${i}" aria-label="冰灯 ${i + 1}">✧</button>`).join("")}</div></div>
      <div class="button-row"><span class="score-line">已点亮 <b id="lantern-count">0</b> / 9</span><button class="primary-button" id="lantern-finish" disabled>点亮小院</button></div>
      <div class="modal-message">点击每一盏灯，把它们逐一点亮。</div>`);
    const tiles = [...modal.querySelectorAll("[data-lantern]")];
    const selected = new Set();
    tiles.forEach(tile => tile.addEventListener("click", () => {
      const id = Number(tile.dataset.lantern);
      if (selected.has(id)) selected.delete(id); else selected.add(id);
      tile.classList.toggle("on", selected.has(id));
      document.getElementById("lantern-count").textContent = String(selected.size);
      document.getElementById("lantern-finish").disabled = selected.size !== 9;
    }));
    document.getElementById("lantern-finish").addEventListener("click", () => finishActivity(activity, 22, "九盏冰灯次第亮起，真好看。"));
  }

  function renderTouhu(activity) {
    modalLayout(activity, "挑一只壶投进圈环，五支箭看看能纳几份福气。", `
      <div class="game-board ring-board">
        <div class="ring-score">命中 <b id="touhu-score">0</b> · 投掷 <b id="touhu-turn">0 / 5</b></div>
        ${[0, 1, 2].map((i) => `<button class="ring-pot" data-pot="${i}" aria-label="投向${["左", "中", "右"][i]}壶"><span class="ring-target"></span></button>`).join("")}
      </div>
      <div class="modal-message" id="game-message">点击其中一只壶，投出一支箭。</div>`);
    let score = 0;
    let turn = 0;
    const pots = [...modal.querySelectorAll("[data-pot]")];
    pots.forEach(pot => pot.addEventListener("click", () => {
      if (turn >= 5) return;
      turn++;
      const distance = Math.abs(Number(pot.dataset.pot) - 1);
      const success = Math.random() > (distance ? .53 : .22);
      if (success) score++;
      document.getElementById("touhu-score").textContent = String(score);
      document.getElementById("touhu-turn").textContent = `${turn} / 5`;
      document.getElementById("game-message").textContent = success ? "好准！箭稳稳落进壶里，纳福啦。" : "箭尖擦过壶沿，飘进了一旁的雪地。";
      if (turn === 5) window.setTimeout(() => finishActivity(activity, 15 + score * 6, `五投命中 ${score} 支，福气满满。`), 650);
    }));
  }

  function renderCarving(activity) {
    modalLayout(activity, "冰雕的轮廓已经刻好，点击闪光处完成最后五处打磨。", `
      <div class="game-board" style="height:250px;display:grid;place-items:center;position:relative;background:radial-gradient(ellipse at 50% 75%,#cbdedb,#eaf2eb)">
        <svg viewBox="0 0 260 240" width="220" height="220" aria-label="雪花冰雕">
          <defs><linearGradient id="ice-gradient" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#f6fbf3"/><stop offset=".48" stop-color="#b9d8d2"/><stop offset="1" stop-color="#e6f4ec"/></linearGradient></defs>
          <path d="M130 22 153 72 207 49 190 105 241 129 190 151 211 205 155 184 130 231 106 183 49 208 70 152 19 129 71 106 49 51 105 73Z" fill="url(#ice-gradient)" stroke="#9ebeb8" stroke-width="3"/>
          <path d="M130 67 145 111 190 129 145 146 130 190 114 146 70 129 114 111Z" fill="#eef7ec" stroke="#a9c5bd" stroke-width="2"/>
        </svg>
        ${[0,1,2,3,4].map(i => `<button data-carve="${i}" aria-label="打磨位置 ${i+1}" style="position:absolute;left:${[50,66,77,40,58][i]}%;top:${[30,45,65,66,53][i]}%;width:24px;height:24px;border:0;border-radius:50%;color:#c4a66f;background:#fff9ddc9;cursor:pointer;box-shadow:0 0 0 5px #fff5;transition:.2s">✧</button>`).join("")}
      </div>
      <div class="button-row"><span class="score-line">已打磨 <b id="carve-count">0</b> / 5</span><button class="primary-button" id="carve-finish" disabled>完成冰雕</button></div>
      <div class="modal-message">找到闪光的位置，逐个点一下。</div>`);
    const points = new Set();
    modal.querySelectorAll("[data-carve]").forEach(button => button.addEventListener("click", () => {
      points.add(button.dataset.carve);
      button.textContent = "✓";
      button.disabled = true;
      button.style.color = "#fff";
      button.style.background = "#78a295";
      document.getElementById("carve-count").textContent = String(points.size);
      document.getElementById("carve-finish").disabled = points.size < 5;
    }));
    document.getElementById("carve-finish").addEventListener("click", () => finishActivity(activity, 20, "冰雕打磨完成，映着雪光晶莹剔透。"));
  }

  function renderSnowdraw(activity) {
    modalLayout(activity, "在院子里画一幅雪地小画，留下你的冬日心情。", `
      <div class="game-board snow-draw-board"><canvas id="snow-canvas"></canvas></div>
      <div class="button-row"><span class="score-line">画了 <b id="draw-distance">0</b> 米</span><div class="right-buttons"><button class="soft-button" id="draw-clear">重画</button><button class="primary-button" id="draw-finish">收好画作</button></div></div>
      <div class="modal-message">按住鼠标在画布上自由涂画，画够一点点就能收起来。</div>`);
    const drawCanvas = document.getElementById("snow-canvas");
    const drawCtx = drawCanvas.getContext("2d");
    setupDrawCanvas(drawCanvas, drawCtx, "#7a9a8b", 3);
    let drawing = false;
    let distance = 0;
    drawCanvas.addEventListener("pointerdown", event => {
      drawing = true;
      drawCanvas.setPointerCapture(event.pointerId);
      const p = pointerPosition(drawCanvas, event);
      drawCtx.beginPath();
      drawCtx.moveTo(p.x, p.y);
    });
    drawCanvas.addEventListener("pointermove", event => {
      if (!drawing) return;
      const p = pointerPosition(drawCanvas, event);
      drawCtx.lineTo(p.x, p.y);
      drawCtx.stroke();
      distance++;
      document.getElementById("draw-distance").textContent = String(distance);
    });
    drawCanvas.addEventListener("pointerup", () => { drawing = false; });
    drawCanvas.addEventListener("pointercancel", () => { drawing = false; });
    document.getElementById("draw-clear").addEventListener("click", () => {
      drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
      distance = 0;
      document.getElementById("draw-distance").textContent = "0";
    });
    document.getElementById("draw-finish").addEventListener("click", () => {
      if (distance < 10) {
        showToast("再画上几笔，让画作更完整一些");
        return;
      }
      finishActivity(activity, 14 + Math.min(16, Math.floor(distance / 8)), "雪地画作收进了冬日画册。");
    });
  }

  function renderFeed(activity) {
    const foods = [["🌾", "鱼食"], ["🍞", "面包屑"], ["🫘", "小豆子"]];
    let feed = 0;
    let food = 0;
    modalLayout(activity, "选一种小鱼爱吃的点心，喂给池里的锦鲤。", `
      <div class="game-board fishing-pond" style="height:165px;border-radius:50%;margin:0 auto;width:80%">
        <div style="position:absolute;left:25%;top:51%;font-size:20px">🐟</div>
        <div style="position:absolute;left:55%;top:32%;font-size:17px;transform:scaleX(-1)">🐠</div>
        <div style="position:absolute;left:70%;top:60%;font-size:15px">🐟</div>
      </div>
      <div class="dress-options" style="margin-top:14px">${foods.map(([icon, name], i) => `<button class="dress-option${i === 0 ? " selected" : ""}" data-food="${i}"><span>${icon}</span>${name}</button>`).join("")}</div>
      <div class="button-row"><span class="score-line">已喂 <b id="feed-count">0</b> / 5 次</span><button class="primary-button" id="feed-throw">撒一把</button></div>
      <div class="modal-message" id="game-message">锦鲤在水面等着呢。</div>`);
    const foodButtons = [...modal.querySelectorAll("[data-food]")];
    foodButtons.forEach(button => button.addEventListener("click", () => {
      food = Number(button.dataset.food);
      foodButtons.forEach(el => el.classList.toggle("selected", el === button));
    }));
    document.getElementById("feed-throw").addEventListener("click", () => {
      feed++;
      document.getElementById("feed-count").textContent = String(feed);
      document.getElementById("game-message").textContent = ["鱼食撒进水里，锦鲤游过来啦。", "小鱼摇着尾巴，水面泛起圈圈涟漪。", "锦鲤吃饱了，开心地绕着池边游。"][food];
      if (feed >= 5) window.setTimeout(() => finishActivity(activity, 18, "锦鲤吃得饱饱的，向你摇了摇尾巴。"), 500);
    });
  }

  function openMap() {
    const backdrop = document.getElementById("map-backdrop");
    const grid = document.getElementById("map-grid");
    grid.innerHTML = activities.map(item => `<button class="map-location" data-map-location="${item.id}"><span>${item.icon}</span><b>${item.tag}</b><small>${saved.completed.includes(item.id) ? "已体验 · 再去看看" : "点击前往"}</small></button>`).join("");
    grid.querySelectorAll("[data-map-location]").forEach(button => button.addEventListener("click", () => {
      travelTo(button.dataset.mapLocation);
      backdrop.hidden = true;
    }));
    backdrop.hidden = false;
  }

  function claimReward() {
    if (saved.completed.length < 4 || saved.claimed) return;
    saved.claimed = true;
    saved.coins += 80;
    persist();
    updateHud();
    playSound(820);
    showToast("今日礼物已收下：雪花币 +80");
  }

  canvas.addEventListener("click", event => {
    if (activeActivity) return;
    const camera = cameraOffset();
    const x = event.clientX + camera.x;
    const y = event.clientY + camera.y;
    const nearby = activities
      .map(item => ({ item, distance: Math.hypot(item.x - x, item.y - y) }))
      .filter(entry => entry.distance < 85)
      .sort((a, b) => a.distance - b.distance)[0];
    if (nearby && Math.hypot(nearby.item.x - player.x, nearby.item.y - player.y) < 105) {
      openActivity(nearby.item);
      return;
    }
    clickTarget = { x: clamp(x, 100, world.width - 100), y: clamp(y, 100, world.height - 100) };
  });

  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) event.preventDefault();
    if (key === "escape") {
      if (!document.getElementById("map-backdrop").hidden) document.getElementById("map-backdrop").hidden = true;
      else closeActivity();
      return;
    }
    if (activeActivity) return;
    keys.add(key);
    if (key === "e" && nearestActivity) openActivity(nearestActivity);
    if (key === "m") openMap();
  });
  window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());
  window.addEventListener("resize", resize);
  document.getElementById("map-toggle").addEventListener("click", openMap);
  document.getElementById("map-close").addEventListener("click", () => { document.getElementById("map-backdrop").hidden = true; });
  document.getElementById("map-backdrop").addEventListener("click", event => {
    if (event.target === event.currentTarget) event.currentTarget.hidden = true;
  });
  document.getElementById("modal-backdrop").addEventListener("click", event => {
    if (event.target === event.currentTarget) closeActivity();
  });
  document.getElementById("help-button").addEventListener("click", () => {
    showToast("WASD / 方向键移动 · 点击雪路行走 · 靠近活动按 E · 按 M 查看地图");
  });
  document.getElementById("sound-toggle").addEventListener("click", event => {
    audioEnabled = !audioEnabled;
    event.currentTarget.style.color = audioEnabled ? "#4c8b7b" : "";
    event.currentTarget.title = audioEnabled ? "关闭音效" : "开启音效";
    if (audioEnabled) playSound(650);
    showToast(audioEnabled ? "轻柔音效已开启" : "音效已关闭");
  });
  document.getElementById("reward-status").addEventListener("click", claimReward);

  resize();
  updateHud();
  updateClock();
  window.setInterval(updateClock, 30000);
  requestAnimationFrame(frame);
})();
