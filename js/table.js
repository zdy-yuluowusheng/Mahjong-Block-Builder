/**
 * @file 3D 桌面环境与场景光照模块 (支持本地 file:// 双击免服务器运行)
 * @description 管理 Three.js 场景平衡光照、麻将台面、对齐辅助网格、木质边框与机位预设
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class TableManager {
    /**
     * 初始化桌面与环境管理器
     * @param {THREE.Scene} scene Three.js 场景对象
     * @param {THREE.PerspectiveCamera} camera 摄像机对象
     * @param {THREE.OrbitControls} controls 轨道控制器对象
     */
    constructor(scene, camera, controls) {
      this.scene = scene;
      this.camera = camera;
      this.controls = controls;

      /** @type {THREE.Mesh|null} 台面网格 */
      this.tableMesh = null;
      /** @type {THREE.MeshStandardMaterial|null} 台面材质 */
      this.tableMat = null;

      this.initLights();
      this.initTable();
    }

    /**
     * 初始化平衡柔和的高清光照系统
     * @private
     * @returns {void}
     */
    initLights() {
      // 1. 半球天光：提供纯白天空漫反射与深色背景下的平衡柔光
      const hemiLight = new THREE.HemisphereLight(0xcfd8dc, 0x060911, 0.45);
      this.scene.add(hemiLight);

      // 2. 环境漫射光 (柔顺护眼，杜绝过曝刺眼)
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.32);
      this.scene.add(ambientLight);

      // 3. 主平行高光与立体柔和阴影
      const dirLight = new THREE.DirectionalLight(0xffffff, 0.88);
      dirLight.position.set(24, 48, 22);
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.width = 2048;
      dirLight.shadow.mapSize.height = 2048;
      dirLight.shadow.camera.near = 10;
      dirLight.shadow.camera.far = 120;
      dirLight.shadow.camera.left = -34;
      dirLight.shadow.camera.right = 34;
      dirLight.shadow.camera.top = 34;
      dirLight.shadow.camera.bottom = -34;
      dirLight.shadow.bias = -0.0003;
      this.scene.add(dirLight);

      // 4. 侧面柔和补光
      const fillLight = new THREE.DirectionalLight(0x94a3b8, 0.25);
      fillLight.position.set(-24, 24, -22);
      this.scene.add(fillLight);
    }

    /**
     * 程序化生成真实麻将桌深绿色编织绒布材质贴图 (沉稳哑光、人字织物与细腻纤维感)
     * @returns {THREE.CanvasTexture} 绒布织物纹理贴图
     */
    createFeltTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');

      // 1. 经典麻将专用深绿绒布底色 (深邃沉静、舒适护眼)
      ctx.fillStyle = '#0d3822';
      ctx.fillRect(0, 0, 512, 512);

      // 2. 细密人字形编织织物横纵纹理
      const step = 8;
      for (let y = 0; y < 512; y += step) {
        for (let x = 0; x < 512; x += step) {
          const isOdd = Math.floor(y / step) % 2 === 0;
          ctx.beginPath();
          if (isOdd) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + step, y + step);
          } else {
            ctx.moveTo(x, y + step);
            ctx.lineTo(x + step, y);
          }
          ctx.strokeStyle = (x + y) % (step * 2) === 0 ? 'rgba(22, 101, 52, 0.35)' : 'rgba(5, 46, 22, 0.45)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      // 3. 细腻绒毛纤维微颗粒噪点
      const imgData = ctx.getImageData(0, 0, 512, 512);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        const noise = (Math.random() - 0.5) * 14;
        data[i] = Math.max(0, Math.min(255, data[i] + noise));
        data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + noise));
        data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + noise));
      }
      ctx.putImageData(imgData, 0, 0);

      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(16, 16);
      return texture;
    }

    /**
     * 构建麻将桌呢绒台面、网格吸附线与防跌落木质围边
     * @private
     * @returns {void}
     */
    initTable() {
      const feltTexture = this.createFeltTexture();
      const tableGeo = new THREE.BoxGeometry(60, 2, 60);
      this.tableMat = new THREE.MeshStandardMaterial({
        map: feltTexture,
        roughness: 0.98,
        metalness: 0.0
      });
      this.tableMesh = new THREE.Mesh(tableGeo, this.tableMat);
      this.tableMesh.position.set(0, -1, 0);
      this.tableMesh.receiveShadow = true;
      this.scene.add(this.tableMesh);

      // 吸附辅助网格线 (深绿微显半透明浅线，便于对齐且极其护眼舒适)
      const gridHelper = new THREE.GridHelper(54, 45, 0x16a34a, 0x0a2e1c);
      gridHelper.material.opacity = 0.22;
      gridHelper.material.transparent = true;
      gridHelper.position.y = 0.005;
      this.scene.add(gridHelper);

      // 木质边框
      const borderMat = new THREE.MeshStandardMaterial({
        color: 0x451a03,
        roughness: 0.35,
        metalness: 0.1
      });
      const borderGeoH = new THREE.BoxGeometry(64, 3, 2);
      const borderGeoV = new THREE.BoxGeometry(2, 3, 64);

      const b1 = new THREE.Mesh(borderGeoH, borderMat);
      b1.position.set(0, -0.5, 31);
      b1.castShadow = true;
      const b2 = new THREE.Mesh(borderGeoH, borderMat);
      b2.position.set(0, -0.5, -31);
      b2.castShadow = true;
      const b3 = new THREE.Mesh(borderGeoV, borderMat);
      b3.position.set(31, -0.5, 0);
      b3.castShadow = true;
      const b4 = new THREE.Mesh(borderGeoV, borderMat);
      b4.position.set(-31, -0.5, 0);
      b4.castShadow = true;

      this.scene.add(b1, b2, b3, b4);
    }

    /**
     * 切换至斜俯视机位 (Isometric)
     * @returns {void}
     */
    setCameraIsometric() {
      this.camera.position.set(0, 32, 44);
      this.controls.target.set(0, 2, 0);
    }

    /**
     * 切换至俯视图机位 (Top-down)
     * @returns {void}
     */
    setCameraTop() {
      this.camera.position.set(0, 56, 0.1);
      this.controls.target.set(0, 0, 0);
    }

    /**
     * 切换至正前视机位 (Front view)
     * @returns {void}
     */
    setCameraFront() {
      this.camera.position.set(0, 8, 48);
      this.controls.target.set(0, 4, 0);
    }
  }

  // 挂载到全局命名空间
  MJM.TableManager = TableManager;

})(window.MJM);
