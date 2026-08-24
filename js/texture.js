/**
 * @file 麻将牌面 Canvas 纹理生成引擎模块 (支持本地 file:// 双击免服务器运行)
 * @description 纯 Canvas 矢量动态绘制 34 种标准麻将牌面（512x680超清正楷书法与纯透明水晶边框）
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class MahjongTextureGenerator {
    /**
     * 初始化纹理生成器，创建高分辨率缓存映射
     */
    constructor() {
      /** @type {Map<string, THREE.CanvasTexture>} 实色白玉纹理缓存 */
      this.cacheOpaque = new Map();
      /** @type {Map<string, THREE.CanvasTexture>} 纯透明水晶纹理缓存 */
      this.cacheTransparent = new Map();
      /** @type {number} 画布宽度 */
      this.width = 512;
      /** @type {number} 画布高度 */
      this.height = 680;
    }

    /**
     * 获取或生成指定牌面的 THREE.CanvasTexture
     * @param {string} tileId 牌唯一标识，如 "wan_1", "tong_5", "tiao_1", "zi_zhong"
     * @param {boolean} [isTransparent=false] 是否为纯透明底板
     * @returns {THREE.CanvasTexture} Three.js 纹理对象
     */
    getTexture(tileId, isTransparent = false) {
      const cacheMap = isTransparent ? this.cacheTransparent : this.cacheOpaque;
      if (cacheMap.has(tileId)) {
        return cacheMap.get(tileId);
      }

      const canvas = document.createElement('canvas');
      canvas.width = this.width;
      canvas.height = this.height;
      const ctx = canvas.getContext('2d');

      this.drawTileFace(ctx, tileId, isTransparent);

      const texture = new THREE.CanvasTexture(canvas);
      texture.anisotropy = 16;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      if (THREE.sRGBEncoding) {
        texture.encoding = THREE.sRGBEncoding;
      }
      cacheMap.set(tileId, texture);
      return texture;
    }

    /**
     * 获取牌面的 2D Canvas 数据 URL 用于 UI 底部托盘预览
     * @param {string} tileId 牌标识
     * @returns {string} Base64 Data URL
     */
    getDataURL(tileId) {
      const canvas = document.createElement('canvas');
      canvas.width = 120;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      ctx.scale(120 / this.width, 160 / this.height);
      this.drawTileFace(ctx, tileId, false);
      return canvas.toDataURL();
    }

    /**
     * 绘制麻将牌正面图案与底板
     * @private
     * @param {CanvasRenderingContext2D} ctx 绘图上下文
     * @param {string} tileId 牌标识
     * @param {boolean} isTransparent 是否为纯透明底板
     * @returns {void}
     */
    drawTileFace(ctx, tileId, isTransparent = false) {
      const w = this.width;
      const h = this.height;

      if (isTransparent) {
        // 纯粹水晶透明：完全擦除清空底色
        ctx.clearRect(0, 0, w, h);

        // 绘制一圈精致的水晶高光长方形外轮廓细线
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.lineWidth = 6;
        this.drawRoundedRectPath(ctx, 16, 16, w - 32, h - 32, 28);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
        ctx.lineWidth = 3;
        this.drawRoundedRectPath(ctx, 24, 24, w - 48, h - 48, 20);
        ctx.stroke();
      } else {
        // 纯白羊脂玉底板
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }

      const [type, valStr] = tileId.split('_');
      const val = parseInt(valStr, 10);

      if (type === 'wan') {
        this.drawWan(ctx, val);
      } else if (type === 'tong') {
        this.drawTong(ctx, val);
      } else if (type === 'tiao') {
        this.drawTiao(ctx, val);
      } else if (type === 'zi') {
        this.drawZi(ctx, valStr);
      }
    }

    /**
     * 绘制圆角长方形闭合路径
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} x X 起始坐标
     * @param {number} y Y 起始坐标
     * @param {number} width 宽度
     * @param {number} height 高度
     * @param {number} radius 圆角半径
     * @returns {void}
     */
    drawRoundedRectPath(ctx, x, y, width, height, radius) {
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + width - radius, y);
      ctx.arcTo(x + width, y, x + width, y + radius, radius);
      ctx.lineTo(x + width, y + height - radius);
      ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
      ctx.lineTo(x + radius, y + height);
      ctx.arcTo(x, y + height, x, y + height - radius, radius);
      ctx.lineTo(x, y + radius);
      ctx.arcTo(x, y, x + radius, y, radius);
      ctx.closePath();
    }

    /**
     * 绘制万字牌（1~9万）- 传统正楷书法
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} num 1~9
     * @returns {void}
     */
    drawWan(ctx, num) {
      const chineseNums = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
      const char = chineseNums[num] || '';

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const cx = this.width / 2;
      const topColor = (num === 1 || num === 5 || num === 7 || num === 9) ? '#b91c1c' : '#0f172a';
      const wanColor = '#b91c1c';

      const fontFam = '"Kaiti", "STKaiti", "KaiTi_GB2312", "BiauKai", "DFKai-SB", "FangSong", "Microsoft YaHei", serif';

      // 顶部数字
      ctx.font = `bold 190px ${fontFam}`;
      ctx.fillStyle = topColor;
      ctx.fillText(char, cx, 190);

      // 底部「萬」字
      ctx.font = `bold 205px ${fontFam}`;
      ctx.fillStyle = wanColor;
      ctx.fillText('萬', cx, 475);
    }

    /**
     * 绘制筒子牌（1~9筒）
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} num 1~9
     * @returns {void}
     */
    drawTong(ctx, num) {
      const cx = this.width / 2;
      const cy = this.height / 2;

      if (num === 1) {
        this.drawBigTong(ctx, cx, cy, 155);
        return;
      }

      const r = 52;
      const cGreen = '#15803d';
      const cBlue = '#0369a1';
      const cRed = '#b91c1c';

      const configs = {
        2: [
          { x: cx, y: 175, color: cGreen },
          { x: cx, y: 505, color: cBlue }
        ],
        3: [
          { x: 148, y: 160, color: cBlue },
          { x: cx, y: cy, color: cRed },
          { x: 364, y: 520, color: cGreen }
        ],
        4: [
          { x: 154, y: 185, color: cBlue },
          { x: 358, y: 185, color: cGreen },
          { x: 154, y: 495, color: cGreen },
          { x: 358, y: 495, color: cBlue }
        ],
        5: [
          { x: 148, y: 170, color: cBlue },
          { x: 364, y: 170, color: cGreen },
          { x: cx, y: cy, color: cRed, isCenter: true },
          { x: 148, y: 510, color: cGreen },
          { x: 364, y: 510, color: cBlue }
        ],
        6: [
          { x: 158, y: 158, color: cGreen },
          { x: 354, y: 158, color: cGreen },
          { x: 158, y: cy, color: cRed },
          { x: 354, y: cy, color: cRed },
          { x: 158, y: 522, color: cRed },
          { x: 354, y: 522, color: cRed }
        ],
        7: [
          { x: 135, y: 140, color: cGreen },
          { x: cx, y: 210, color: cGreen },
          { x: 377, y: 280, color: cGreen },
          { x: 154, y: 430, color: cRed },
          { x: 358, y: 430, color: cRed },
          { x: 154, y: 555, color: cRed },
          { x: 358, y: 555, color: cRed }
        ],
        8: [
          { x: 158, y: 130, color: cBlue },
          { x: 354, y: 130, color: cBlue },
          { x: 158, y: 270, color: cBlue },
          { x: 354, y: 270, color: cBlue },
          { x: 158, y: 410, color: cGreen },
          { x: 354, y: 410, color: cGreen },
          { x: 158, y: 550, color: cGreen },
          { x: 354, y: 550, color: cGreen }
        ],
        9: [
          { x: 138, y: 150, color: cBlue },
          { x: cx, y: 150, color: cGreen },
          { x: 374, y: 150, color: cRed },
          { x: 138, y: cy, color: cBlue },
          { x: cx, y: cy, color: cGreen },
          { x: 374, y: cy, color: cRed },
          { x: 138, y: 530, color: cBlue },
          { x: cx, y: 530, color: cGreen },
          { x: 374, y: 530, color: cRed }
        ]
      };

      const list = configs[num] || [];
      list.forEach(pt => {
        this.drawSingleTong(ctx, pt.x, pt.y, r, pt.color);
      });
    }

    /**
     * 绘制单个立体同心圆筒子
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} x 中心 X
     * @param {number} y 中心 Y
     * @param {number} radius 外圆半径
     * @param {string} color 颜色
     * @returns {void}
     */
    drawSingleTong(ctx, x, y, radius, color) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, radius * 0.58, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, radius * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }

    /**
     * 绘制一筒（经典大太阳花同心圆）
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} cx 中心 X
     * @param {number} cy 中心 Y
     * @param {number} r 外半径
     * @returns {void}
     */
    drawBigTong(ctx, cx, cy, r) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#b91c1c';
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI * 2) / 16;
        const x1 = cx + Math.cos(angle) * (r * 0.4);
        const y1 = cy + Math.sin(angle) * (r * 0.4);
        const x2 = cx + Math.cos(angle) * (r * 0.92);
        const y2 = cy + Math.sin(angle) * (r * 0.92);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
      ctx.fillStyle = '#15803d';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#b91c1c';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.08, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }

    /**
     * 绘制条子牌（1~9条）
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} num 1~9
     * @returns {void}
     */
    drawTiao(ctx, num) {
      const cx = this.width / 2;
      const cy = this.height / 2;

      if (num === 1) {
        this.drawYaoJi(ctx, cx, cy);
        return;
      }

      const cGreen = '#15803d';
      const cRed = '#b91c1c';
      const cBlue = '#0369a1';

      const configs = {
        2: [
          { x: cx, y: 175, h: 165, c: cGreen },
          { x: cx, y: 505, h: 165, c: cBlue }
        ],
        3: [
          { x: cx, y: 160, h: 145, c: cBlue },
          { x: 160, y: 480, h: 145, c: cGreen },
          { x: 352, y: 480, h: 145, c: cGreen }
        ],
        4: [
          { x: 165, y: 175, h: 155, c: cGreen },
          { x: 347, y: 175, h: 155, c: cRed },
          { x: 165, y: 505, h: 155, c: cRed },
          { x: 347, y: 505, h: 155, c: cGreen }
        ],
        5: [
          { x: 148, y: 170, h: 145, c: cGreen },
          { x: 364, y: 170, h: 145, c: cBlue },
          { x: cx, y: cy, h: 145, c: cRed },
          { x: 148, y: 510, h: 145, c: cBlue },
          { x: 364, y: 510, h: 145, c: cGreen }
        ],
        6: [
          { x: 148, y: 170, h: 145, c: cGreen },
          { x: cx, y: 170, h: 145, c: cGreen },
          { x: 364, y: 170, h: 145, c: cGreen },
          { x: 148, y: 510, h: 145, c: cGreen },
          { x: cx, y: 510, h: 145, c: cGreen },
          { x: 364, y: 510, h: 145, c: cGreen }
        ],
        7: [
          { x: cx, y: 130, h: 105, c: cRed },
          { x: 148, y: 290, h: 105, c: cGreen },
          { x: 364, y: 290, h: 105, c: cGreen },
          { x: 128, y: 515, h: 125, c: cGreen },
          { x: 213, y: 515, h: 125, c: cGreen },
          { x: 299, y: 515, h: 125, c: cGreen },
          { x: 384, y: 515, h: 125, c: cGreen }
        ],
        8: [
          { x: 154, y: 180, h: 122, c: cGreen, rot: 0.2 },
          { x: 230, y: 180, h: 122, c: cGreen, rot: -0.2 },
          { x: 294, y: 180, h: 122, c: cGreen, rot: 0.2 },
          { x: 358, y: 180, h: 122, c: cGreen, rot: -0.2 },
          { x: 154, y: 500, h: 122, c: cGreen, rot: -0.2 },
          { x: 230, y: 500, h: 122, c: cGreen, rot: 0.2 },
          { x: 294, y: 500, h: 122, c: cGreen, rot: -0.2 },
          { x: 358, y: 500, h: 122, c: cGreen, rot: 0.2 }
        ],
        9: [
          { x: 148, y: 150, h: 115, c: cGreen },
          { x: cx, y: 150, h: 115, c: cBlue },
          { x: 364, y: 150, h: 115, c: cRed },
          { x: 148, y: cy, h: 115, c: cGreen },
          { x: cx, y: cy, h: 115, c: cBlue },
          { x: 364, y: 150, h: 115, c: cRed },
          { x: 148, y: 530, h: 115, c: cGreen },
          { x: cx, y: 530, h: 115, c: cBlue },
          { x: 364, y: 530, h: 115, c: cRed }
        ]
      };

      const list = configs[num] || [];
      list.forEach(b => {
        this.drawBambooStick(ctx, b.x, b.y, b.h, b.c, b.rot || 0);
      });
    }

    /**
     * 绘制加粗立体竹节
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} x X 坐标
     * @param {number} y Y 坐标
     * @param {number} h 高度
     * @param {string} color 颜色
     * @param {number} [rot=0] 旋转弧度
     * @returns {void}
     */
    drawBambooStick(ctx, x, y, h, color, rot = 0) {
      ctx.save();
      ctx.translate(x, y);
      if (rot) ctx.rotate(rot);

      const w = 30;
      const halfH = h / 2;

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, -halfH, w / 2, Math.PI, 0);
      ctx.lineTo(w / 2, halfH);
      ctx.arc(0, halfH, w / 2, 0, Math.PI);
      ctx.lineTo(-w / 2, -halfH);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-w / 2, -4, w, 8);

      ctx.restore();
    }

    /**
     * 绘制一条（幺鸡孔雀）
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {number} cx 中心 X
     * @param {number} cy 中心 Y
     * @returns {void}
     */
    drawYaoJi(ctx, cx, cy) {
      ctx.save();
      ctx.translate(cx, cy);

      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.ellipse(0, 30, 72, 105, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.ellipse(0, 40, 42, 68, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(0, -90, 48, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#b91c1c';
      ctx.beginPath();
      ctx.arc(-18, -142, 18, 0, Math.PI * 2);
      ctx.arc(6, -150, 20, 0, Math.PI * 2);
      ctx.arc(28, -138, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(16, -96, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(18, -96, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.moveTo(40, -100);
      ctx.lineTo(76, -90);
      ctx.lineTo(40, -80);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 14;
      for (let a = -0.5; a <= 0.5; a += 0.25) {
        ctx.beginPath();
        ctx.moveTo(0, 100);
        ctx.quadraticCurveTo(a * 140, 190, a * 120, 250);
        ctx.stroke();

        ctx.fillStyle = '#b91c1c';
        ctx.beginPath();
        ctx.arc(a * 120, 250, 12, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    /**
     * 绘制字牌（东南西北、中发白）
     * @private
     * @param {CanvasRenderingContext2D} ctx 上下文
     * @param {string} code 标识，如 "dong", "zhong", "fa", "bai"
     * @returns {void}
     */
    drawZi(ctx, code) {
      const cx = this.width / 2;
      const cy = this.height / 2;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const map = {
        dong: { char: '東', color: '#0f172a' },
        nan:  { char: '南', color: '#0f172a' },
        xi:   { char: '西', color: '#0f172a' },
        bei:  { char: '北', color: '#0f172a' },
        zhong:{ char: '中', color: '#b91c1c' },
        fa:   { char: '發', color: '#15803d' },
        bai:  { char: '',  color: '#0284c7', isBai: true }
      };

      const item = map[code] || { char: '🀄', color: '#b91c1c' };

      if (item.isBai) {
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 28;
        ctx.strokeRect(80, 100, 352, 480);

        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 8;
        ctx.strokeRect(104, 124, 304, 432);
        return;
      }

      const fontFam = '"Kaiti", "STKaiti", "KaiTi_GB2312", "BiauKai", "DFKai-SB", "FangSong", "Microsoft YaHei", serif';
      ctx.font = `bold 320px ${fontFam}`;
      ctx.fillStyle = item.color;
      ctx.fillText(item.char, cx, cy + 10);
    }
  }

  // 挂载到全局命名空间
  MJM.MahjongTextureGenerator = MahjongTextureGenerator;
  MJM.textureGen = new MahjongTextureGenerator();

})(window.MJM);
