/**
 * 摄像头PWA应用主类
 * 负责管理摄像头启动、停止、拍照和镜像切换功能
 */
export class CameraApp {
    constructor() {
        // DOM元素引用
        this.video = document.getElementById('video');
        this.mainBtn = document.getElementById('main-btn');
        this.mirrorBtn = document.getElementById('mirror-btn');
        
        // 应用状态
        this.stream = null;
        this.isMirrored = false;
        this.isRunning = false;
        this.isStarting = false;
        this._startSession = 0;
        
        // 初始化应用
        this.init();
    }
    
    /**
     * 初始化应用
     * 绑定事件监听器和检查浏览器支持
     */
    init() {
        this.bindEvents();
        this.checkBrowserSupport();
    }
    
    /**
     * 绑定事件监听器
     */
    bindEvents() {
        this.mainBtn.addEventListener('click', () => this.handleMainButtonClick());
        this.mirrorBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.toggleMirror();
        });
    }
    
    /**
     * 检查浏览器支持
     */
    checkBrowserSupport() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            console.error('浏览器不支持摄像头功能');
        }
    }
    
    /**
     * 处理主按钮点击事件
     * 根据当前状态决定启动摄像头或拍照
     */
    async handleMainButtonClick() {
        if (this.isRunning) {
            await this.takePhoto();
        } else {
            await this.startCamera();
        }
    }
    
    /**
     * 启动摄像头
     */
    async startCamera() {
        if (this.isRunning || this.isStarting) return;
        const getUserMedia = navigator?.mediaDevices?.getUserMedia;
        if (typeof getUserMedia !== 'function') {
            this.handleError(new Error('浏览器不支持摄像头功能'));
            return;
        }
        const session = ++this._startSession;
        this.isStarting = true;
        try {
            this.updateMainButton('启动中...', true);
            
            // 获取摄像头权限
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { 
                    width: { ideal: 1280 }, 
                    height: { ideal: 720 }, 
                    facingMode: 'user' 
                },
                audio: false
            });

            if (session !== this._startSession) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            
            this.stream = stream;
            // 设置视频源
            this.video.srcObject = this.stream;
            this.video.onloadedmetadata = async () => {
                if (session !== this._startSession) return;
                try {
                    await this.video.play();
                    if (session !== this._startSession) return;
                    this.isRunning = true;
                    this.isStarting = false;
                    this.updateMainButton('拍照', false);
                    this.mirrorBtn.disabled = false;
                } catch (err) {
                    if (session !== this._startSession) return;
                    this.stopCamera();
                    this.handleError(err);
                }
            };
        } catch (error) {
            if (session !== this._startSession) return;
            this.isStarting = false;
            this.handleError(error);
        }
    }
    
    /**
     * 停止摄像头
     */
    stopCamera() {
        this._startSession++;
        this.isStarting = false;
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        if (this.video) {
            this.video.onloadedmetadata = null;
            this.video.srcObject = null;
        }
        this.isRunning = false;
        this.updateMainButton('启动', false);
        this.mirrorBtn.disabled = true;
    }
    
    /**
     * 处理错误
     * @param {Error} error - 错误对象
     */
    handleError(error) {
        console.error('摄像头错误:', error);
        this.updateMainButton('启动', false);
    }
    
    /**
     * 更新主按钮状态
     * @param {string} text - 按钮文字
     * @param {boolean} disabled - 是否禁用
     */
    updateMainButton(text, disabled) {
        this.mainBtn.textContent = text;
        this.mainBtn.disabled = disabled;
        
        // 添加加载动画
        if (text === '启动中...') {
            this.mainBtn.classList.add('loading');
        } else {
            this.mainBtn.classList.remove('loading');
        }
    }
    
    /**
     * 切换镜像模式
     */
    toggleMirror() {
        // 只有在摄像头运行时才能切换镜像
        if (!this.isRunning) {
            return;
        }
        
        this.isMirrored = !this.isMirrored;
        
        if (this.isMirrored) {
            this.video.style.transform = 'scaleX(-1)';
            this.mirrorBtn.textContent = '镜像';
        } else {
            this.video.style.transform = 'scaleX(1)';
            this.mirrorBtn.textContent = '非镜像';
        }
    }
    
    /**
     * 拍照功能
     */
    async takePhoto() {
        if (!this.isRunning || !this.video?.videoWidth || !this.video?.videoHeight) return;
        
        try {
            const canvas = this.createCanvas();
            const ctx = canvas.getContext('2d');
            
            // 设置canvas尺寸
            canvas.width = this.video.videoWidth;
            canvas.height = this.video.videoHeight;
            
            // 绘制视频帧
            this.drawVideoFrame(ctx, canvas);
            
            // 下载照片
            this.downloadPhoto(canvas);
            
            // 闪光效果
            this.showFlash();
        } catch (error) {
            console.error('拍照失败:', error);
        }
    }
    
    /**
     * 创建canvas元素
     * @returns {HTMLCanvasElement} canvas元素
     */
    createCanvas() {
        return document.createElement('canvas');
    }
    
    /**
     * 绘制视频帧到canvas
     * @param {CanvasRenderingContext2D} ctx - canvas上下文
     * @param {HTMLCanvasElement} canvas - canvas元素
     */
    drawVideoFrame(ctx, canvas) {
        ctx.save(); // 保存当前变换状态
        
        if (this.isMirrored) {
            ctx.scale(-1, 1);
            ctx.drawImage(this.video, -canvas.width, 0, canvas.width, canvas.height);
        } else {
            ctx.drawImage(this.video, 0, 0, canvas.width, canvas.height);
        }
        
        ctx.restore(); // 恢复变换状态
    }
    
    /**
     * 下载照片
     * @param {HTMLCanvasElement} canvas - canvas元素
     */
    downloadPhoto(canvas) {
        canvas.toBlob((blob) => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `photo_${Date.now()}.jpg`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, 'image/jpeg', 0.9);
    }
    
    /**
     * 显示闪光效果
     */
    showFlash() {
        const flashEl = document.getElementById('flash');
        if (!flashEl) return;
        flashEl.style.opacity = '1';
        setTimeout(() => {
            flashEl.style.opacity = '0';
        }, 100);
    }
}

// 初始化应用
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const app = new CameraApp();
        if (typeof window !== 'undefined') {
            window.addEventListener('pagehide', () => app.stopCamera());
        }
    });
}

// 注册Service Worker
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined') {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js');
    });
}
