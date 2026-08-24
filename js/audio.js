/**
 * @file 音频引擎模块 (支持本地 file:// 双击免服务器运行)
 * @description 基于 Web Audio API 纯代码算法合成麻将碰撞、落桌、吸附与引爆音效
 */

window.MJM = window.MJM || {};

(function (MJM) {
  class SoundEngine {
    /**
     * 初始化 Web Audio 上下文与参数
     */
    constructor() {
      /** @type {AudioContext|null} */
      this.ctx = null;
      /** @type {boolean} 是否启用音效 */
      this.enabled = true;
    }

    /**
     * 懒加载启动 AudioContext 并恢复挂起状态
     * @private
     * @returns {void}
     */
    initContext() {
      if (!this.ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
          this.ctx = new AudioContext();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    }

    /**
     * 播放麻将碰撞或落桌清脆敲击声
     * @param {number} [volume=1.0] 音量大小 (0.1 ~ 1.0)
     * @param {number} [pitch=1.0] 音调微调比率 (0.5 ~ 2.0)
     * @returns {void}
     */
    playClack(volume = 1.0, pitch = 1.0) {
      if (!this.enabled) return;
      this.initContext();
      if (!this.ctx) return;

      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1500 * pitch, t);
        osc.frequency.exponentialRampToValueAtTime(340 * pitch, t + 0.05);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2400, t);
        filter.Q.setValueAtTime(4.0, t);

        gain.gain.setValueAtTime(Math.min(volume * 0.45, 0.65), t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(t);
        osc.stop(t + 0.08);
      } catch (e) {
        console.warn('音效播放异常:', e);
      }
    }

    /**
     * 播放精准吸附与放置提示音
     * @returns {void}
     */
    playSnap() {
      if (!this.enabled) return;
      this.initContext();
      if (!this.ctx) return;

      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(900, t);
        osc.frequency.exponentialRampToValueAtTime(1380, t + 0.05);

        gain.gain.setValueAtTime(0.25, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(t);
        osc.stop(t + 0.07);
      } catch (e) {}
    }

    /**
     * 播放投球发射与冲击音效
     * @returns {void}
     */
    playShoot() {
      if (!this.enabled) return;
      this.initContext();
      if (!this.ctx) return;

      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(360, t);
        osc.frequency.exponentialRampToValueAtTime(85, t + 0.18);

        gain.gain.setValueAtTime(0.35, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(t);
        osc.stop(t + 0.22);
      } catch (e) {}
    }

    /**
     * 播放爆炸与冲击波音效
     * @returns {void}
     */
    playExplosion() {
      if (!this.enabled) return;
      this.initContext();
      if (!this.ctx) return;

      try {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'square';
        osc.frequency.setValueAtTime(130, t);
        osc.frequency.exponentialRampToValueAtTime(30, t + 0.4);

        gain.gain.setValueAtTime(0.5, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(t);
        osc.stop(t + 0.48);
      } catch (e) {}
    }
  }

  // 挂载到全局命名空间
  MJM.SoundEngine = SoundEngine;
  MJM.soundEngine = new SoundEngine();

})(window.MJM);
