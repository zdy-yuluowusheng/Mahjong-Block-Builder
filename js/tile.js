/**
 * @file 麻将 3D 模型与材质工厂模块 (支持本地 file:// 双击免服务器运行)
 * @description 构建严格精确尺寸（宽2.4, 高3.2, 厚1.6）的圆角几何体，解决 ExtrudeGeometry bevelSize 导致的几何膨胀穿模
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class MahjongTileFactory {
    /**
     * 初始化圆角几何体规格与材质系统
     */
    constructor() {
      /** @type {number} 麻将最终精确宽度 X */
      this.sizeX = 2.4;
      /** @type {number} 麻将最终精确高度 Y */
      this.sizeY = 3.2;
      /** @type {number} 麻将最终精确厚度 Z */
      this.sizeZ = 1.6;

      /** @type {number} 白玉层厚度 */
      this.whiteThickness = 1.08;
      /** @type {number} 亚克力背板厚度 */
      this.backThickness = 0.52;
      /** @type {number} 圆角倒角半径 */
      this.bevelRadius = 0.16;

      /** @type {string} 当前材质风格主题: 'green' | 'blue' | 'gold' | 'transparent' */
      this.currentTheme = 'green';

      this.initGeometries();
      this.initMaterials();
    }

    /**
     * 构建严格匹配最终尺寸的圆角几何体并正确映射正面 UV
     * @private
     * @returns {void}
     */
    initGeometries() {
      this.whiteGeo = this.createExactRoundedBoxGeometry(
        this.sizeX,
        this.sizeY,
        this.whiteThickness,
        this.bevelRadius,
        4
      );

      this.backGeo = this.createExactRoundedBoxGeometry(
        this.sizeX,
        this.sizeY,
        this.backThickness,
        this.bevelRadius,
        4
      );

      // 整体一体化圆角长方体（用于水晶玻璃长方体实体与虚影）
      this.fullGeo = this.createExactRoundedBoxGeometry(
        this.sizeX,
        this.sizeY,
        this.sizeZ,
        this.bevelRadius,
        4
      );

      // 倒角棱边高光线
      this.edgesGeo = new THREE.EdgesGeometry(this.fullGeo, 20);
    }

    /**
     * 参数化生成严格精确尺寸的圆角长方体 Extrude 几何体
     * 核心修正：扣除 bevelSize 扩张量，确保最终几何体包围盒精确为 [width, height, depth]
     * @param {number} targetWidth 最终精确宽度 (2.4)
     * @param {number} targetHeight 最终精确高度 (3.2)
     * @param {number} targetDepth 最终精确厚度 (1.6 / 1.08 / 0.52)
     * @param {number} radius 倒角半径 (0.16)
     * @param {number} [smoothness=4] 倒角分段光滑度
     * @returns {THREE.BufferGeometry} 生成的精确尺寸 BufferGeometry
     */
    createExactRoundedBoxGeometry(targetWidth, targetHeight, targetDepth, radius, smoothness = 4) {
      const shape = new THREE.Shape();
      
      // 核心几何扣减：ExtrudeGeometry 会在外轮廓上增加 bevelSize(radius)，因此基础轮廓必须扣除 2*radius
      const w = Math.max(0.01, targetWidth - 2 * radius);
      const h = Math.max(0.01, targetHeight - 2 * radius);
      const r = radius;
      const x0 = -w / 2;
      const y0 = -h / 2;

      shape.moveTo(x0 + r, y0);
      shape.lineTo(x0 + w - r, y0);
      shape.absarc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0, false);
      shape.lineTo(x0 + w, y0 + h - r);
      shape.absarc(x0 + w - r, y0 + h - r, r, 0, Math.PI / 2, false);
      shape.lineTo(x0 + r, y0 + h);
      shape.absarc(x0 + r, y0 + h - r, r, Math.PI / 2, Math.PI, false);
      shape.lineTo(x0, y0 + r);
      shape.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);

      const extrudeDepth = Math.max(0.01, targetDepth - 2 * radius);

      const extrudeSettings = {
        steps: 1,
        depth: extrudeDepth,
        bevelEnabled: true,
        bevelSegments: smoothness,
        bevelSize: radius,
        bevelThickness: radius
      };

      const geom = new THREE.ExtrudeGeometry(shape, extrudeSettings);
      geom.center();

      // 精确映射正面 UV 到 [-targetWidth/2, targetWidth/2] 与 [-targetHeight/2, targetHeight/2]
      const posAttr = geom.attributes.position;
      const uvAttr = geom.attributes.uv;
      const totalW = targetWidth;
      const totalH = targetHeight;

      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        const u = Math.max(0, Math.min(1, (x + totalW / 2) / totalW));
        const v = Math.max(0, Math.min(1, (y + totalH / 2) / totalH));
        uvAttr.setXY(i, u, v);
      }
      uvAttr.needsUpdate = true;

      return geom;
    }

    /**
     * 初始化材质系统
     * @private
     * @returns {void}
     */
    initMaterials() {
      this.backColorHex = '#009e47';
      this.updateTheme('green');
    }

    /**
     * 切换材质主题（翡翠绿、宝石蓝、蜜蜡金、水晶玻璃）
     * @param {string} themeKey 'green' | 'blue' | 'gold' | 'transparent'
     * @returns {void}
     */
    updateTheme(themeKey) {
      this.currentTheme = themeKey;

      if (themeKey === 'transparent') {
        // 水晶玻璃长方体物理材质：具有真实玻璃的高光反射、圆角倒角折射，通透率极高
        this.glassMat = new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.28,         // 保持良好透射率，同时在光照下完美显现 6 个面、圆角倒角与体积厚度
          roughness: 0.05,       // 极光滑表面
          metalness: 0.05,
          reflectivity: 0.9,     // 强烈的高光折射反射，棱角分明
          clearcoat: 1.0,        // 玻璃清漆表层
          clearcoatRoughness: 0.03,
          depthWrite: false
        });

        this.backMat = this.glassMat;
      } else {
        const colorMap = {
          green: '#009e47',
          blue: '#0080dc',
          gold: '#f59e0b'
        };
        const colorHex = colorMap[themeKey] || '#009e47';
        this.backColorHex = colorHex;
        this.backMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(colorHex),
          roughness: 0.16,
          metalness: 0.05
        });
      }
    }

    /**
     * 创建一张 3D 麻将牌（支持实色白玉或立体水晶玻璃长方体）
     * @param {string} tileId 牌唯一标识
     * @returns {THREE.Group} 麻将牌 Group 对象
     */
    createTileMesh(tileId) {
      const group = new THREE.Group();
      const isTrans = this.currentTheme === 'transparent';

      const frontTexture = MJM.textureGen.getTexture(tileId, isTrans);
      
      let frontMat;
      if (isTrans) {
        // 水晶玻璃正面：贴图文字清晰浮现，与玻璃物理材质完美融合
        frontMat = new THREE.MeshPhysicalMaterial({
          map: frontTexture,
          transparent: true,
          opacity: 1.0,
          roughness: 0.05,
          metalness: 0.05,
          reflectivity: 0.9,
          clearcoat: 1.0,
          depthWrite: false
        });
      } else {
        // 纯白羊脂玉材质
        frontMat = new THREE.MeshStandardMaterial({
          map: frontTexture,
          roughness: 0.25,
          metalness: 0.0
        });
      }

      const whiteMesh = new THREE.Mesh(this.whiteGeo, frontMat);
      whiteMesh.position.z = this.backThickness / 2;
      whiteMesh.castShadow = !isTrans;
      whiteMesh.receiveShadow = !isTrans;
      group.add(whiteMesh);

      const backMesh = new THREE.Mesh(this.backGeo, this.backMat);
      backMesh.position.z = -this.whiteThickness / 2;
      backMesh.castShadow = !isTrans;
      backMesh.receiveShadow = !isTrans;
      group.add(backMesh);

      // 立体水晶倒角棱边高光线
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: isTrans ? 0.75 : 0.0
      });
      const edgeLines = new THREE.LineSegments(this.edgesGeo, lineMat);
      edgeLines.visible = isTrans;
      group.add(edgeLines);

      group.userData = {
        tileId: tileId,
        isMahjong: true,
        whiteMesh: whiteMesh,
        backMesh: backMesh,
        edgeLines: edgeLines,
        placedId: null
      };

      return group;
    }

    /**
     * 创建半透明放置虚影预览 Mesh (精确尺寸 2.4 x 3.2 x 1.6)
     * @returns {THREE.Mesh} 半透明发光虚影 Mesh
     */
    createGhostMesh() {
      const ghostMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.62,
        wireframe: false
      });
      const ghost = new THREE.Mesh(this.fullGeo, ghostMat);
      ghost.visible = false;
      return ghost;
    }
  }

  // 挂载到全局命名空间
  MJM.MahjongTileFactory = MahjongTileFactory;
  MJM.tileFactory = new MahjongTileFactory();

})(window.MJM);
