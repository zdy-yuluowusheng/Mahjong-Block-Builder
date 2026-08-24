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
      // 1. 半球天光：提供纯白天空漫反射
      const hemiLight = new THREE.HemisphereLight(0xffffff, 0x475569, 0.65);
      this.scene.add(hemiLight);

      // 2. 环境漫射光
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
      this.scene.add(ambientLight);

      // 3. 主平行高光与阴影投射光
      const dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
      dirLight.position.set(22, 46, 20);
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.width = 2048;
      dirLight.shadow.mapSize.height = 2048;
      dirLight.shadow.camera.near = 10;
      dirLight.shadow.camera.far = 110;
      dirLight.shadow.camera.left = -32;
      dirLight.shadow.camera.right = 32;
      dirLight.shadow.camera.top = 32;
      dirLight.shadow.camera.bottom = -32;
      dirLight.shadow.bias = -0.0003;
      this.scene.add(dirLight);

      // 4. 侧面柔和补光
      const fillLight = new THREE.DirectionalLight(0xf0fdf4, 0.5);
      fillLight.position.set(-22, 22, -20);
      this.scene.add(fillLight);
    }

    /**
     * 构建麻将桌呢绒台面、网格吸附线与防跌落木质围边
     * @private
     * @returns {void}
     */
    initTable() {
      const tableGeo = new THREE.BoxGeometry(60, 2, 60);
      this.tableMat = new THREE.MeshStandardMaterial({
        color: 0x166534, // 经典高雅台呢绿
        roughness: 0.8,
        metalness: 0.05
      });
      this.tableMesh = new THREE.Mesh(tableGeo, this.tableMat);
      this.tableMesh.position.set(0, -1, 0);
      this.tableMesh.receiveShadow = true;
      this.scene.add(this.tableMesh);

      // 吸附辅助网格线 (间距与麻将模数匹配)
      const gridHelper = new THREE.GridHelper(54, 45, 0x4ade80, 0x14532d);
      gridHelper.position.y = 0.01;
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
