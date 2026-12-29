# 基礎模組 API 與使用注意事項

> 實際程式碼為準；此文件幫助快速找到可用函式，以及使用時要注意的行為。目錄結構與一般約定見 `docs/dev-conventions.md`。各節依模組分成「Public API」（簽名清單）、「使用注意事項」與「設計決定與補充」（和 dev-conventions 概要簽名不同或補充之處）。

## src/simulation/core（@/simulation/core）

### Public API

Import everything from '@/simulation/core' (index.ts re-exports all of the modules below).

rng.ts
- createRng(seed: number): Rng
- interface Rng { uniform(); normal(); normalArray(n, sigma=1): Float64Array; uniformArray(n): Float64Array; sign(): 1|-1; int(lo, hiInclusive); bernoulli(p); uint32(); fork(label: string|number): Rng; readonly seed }
- deriveSeed(seed, label): number
- normalizeSeed(seed): number
- seedState(seed32): [4 x uint32]
- xoshiro128ss(s0, s1, s2, s3): () => uint32

special.ts
- erf(x), erfc(x), erfcx(x)
- normPdf(z), normCdf(z), normSf(z), normInv(p) — standard normal only
- lgamma(x)
- betaIncReg(a, b, x)
- betaIncRegPair(a, b, x, y=1-x): [I, 1-I]
- binomPmf(k, n, p), binomCdf(k, n, p), binomSf(k, n, p) — binomSf = P(X>k)
- studentTPdf(t, nu), studentTCdf(t, nu), studentTInv(p, nu)

complex.ts (existing exports, plus these added)
- cAbs2, cSqrt (principal value), cExp, cLog, cIsClose(a, b, rtol=1e-12, atol=0), cToString(z, digits=4)

poly.ts (coefficients in descending powers)
- polyval(p, x), polyvalC(p, z): Complex
- polyRoots(p): Complex[]
- polyTrim, polyDer, polyMul, polyAdd
- polyFromRoots(roots): number[]
- polyResidual(p, z), ratvalC(b, a, z)

linalg.ts (Matrix = number[][], Vector = number[]; inputs are never mutated)
- identity(n), zeros(r, c=r), diag(v), clone, transpose
- matMul, matVec, matAdd, matSub, matScale, trace, dot, norm2, outer, normFro, isSymmetric(A, tol)
- luDecompose(A): { lu, perm, sign, singularAt }
- solve(A, b: Vector): Vector, and solve(A, B: Matrix): Matrix
- inv(A), det(A), cholesky(A)
- eigSym(A): { values (descending), vectors (columns) }
- eigvals(A): Complex[] (sorted by |λ| descending)
- sortByModulusDesc(zs)
- spectralRadius(A)
- svd(A): { U, S (descending), V } — thin SVD, A = U diag(S) Vᵀ
- cond(A), rank(A, tol?)
- pinvReg(A, lambda) = (AᵀA+λI)⁻¹Aᵀ, computed through the SVD
- pinv(A)

stats.ts (inputs are ArrayLike<number>)
- sum (Neumaier summation), mean, variance(x, ddof=1), std(x, ddof=1), rms, minMax
- quantile(x, q) (same as np.quantile 'linear'), quantiles(x, qs), median
- histogram(x, bins, range?): { edges, counts, centers, outside }
- meanCI(x, level=0.95): { mean, lo, hi, halfWidth, se, n, level } (Student-t)
- wilsonCI(k, n, level=0.95): { p, lo, hi, center, level }
- autocorr(x, maxLag): number[] (biased, rho[0] = 1)
- effectiveSampleSize(x, maxLag?)
- covariance(x, y, ddof=1), correlation(x, y)

units.ts
- fmt(x, digits=4)
- fmtSI(x, unit, digits=4)
- isSiPrefixable(unit)
- db10, db20, fromDb10, fromDb20
- wrap180(deg) → (-180, 180]; wrapPi(rad) → (-π, π]
- deg2rad, rad2deg, clamp(x, lo, hi)
- fsToRad(tFs, fHz) = 2π f t·1e-15; radToFs(phi, fHz)

### 使用注意事項

**隨機性**
- 每個實驗建立一個根亂數 `const rng = createRng(seed)`，每個雜訊來源各自 `rng.fork('comparator-noise')`、`rng.fork('dither')` 等。
- fork 出來的序列只取決於父 seed 與標籤，與父亂數已經抽了幾個數無關，所以在某處多抽幾個數不會改變其他序列。
- `createRng(child.seed)` 可以精確重現一個 fork；`fork(1)` 與 `fork('1')` 是同一條序列。
- seed 會被縮成 32 位元，小數部分捨去。

**常態分布**
- `normCdf` 在兩端尾巴都準。上尾請用 `normSf(z)` 或 `normCdf(−z)`，不要寫 `1 − normCdf(z)`。
- 例：`P(q=+1) = normCdf(s/σ)`，`E[q] = erf(s/(√2σ)) = 2Φ−1`。

**二項分布**
- `binomSf(k, n, p)` 回傳 `P(X > k)`，尾端也保有完整的相對精度。
- comparator 的精確 `P(G_N > 0)` 是 `binomSf(floor(N/2), N, p)`；N 為偶數時 `G_N = 0` 的平手不計入。
- 規格 §5 的 CLT 式是 `normCdf(m·√N/√(1−m²))`；測試以表格核對：0.5318、0.5996、0.7875、0.9500、0.9900。
- `binomCdf` 的成本約 `O(10·√(npq))`，n = 1e6 時約 0.1 ms；n 不要超過約 1e8。

**線性代數**
- `inv` 與 `solve` 遇到奇異矩陣會丟出訊息含「矩陣奇異（singular）」的 `Error`，要接住並顯示原因（例如 `λ_min = 0` 或缺乏 persistent excitation）。`det` 不會丟例外，奇異時回傳 0 或很小的值；`cond` 在 `σ_min` 恰為 0 時回傳 `Infinity`。
- `eigSym`：特徵值由大到小排序；特徵向量是各欄，每欄絕對值最大的分量取正號。
  - 例：`R = [[1,.99],[.99,1]]` 得到 values `[1.99, 0.01]`，欄向量 `[1,1]/√2` 與 `[1,−1]/√2`。
  - 輸入明顯不對稱時會丟例外；一般矩陣請用 `eigvals`。
- `eigvals(A)[0]` 是主特徵值，`spectralRadius(A) = |eigvals(A)[0]|`；穩定的條件是 `spectralRadius < 1`。
- 複數特徵值與根一定以精確的共軛對出現。
- `pinvReg(A, λ)` 是正則化的 preconditioner（`(R+λI)⁻¹` 型式）。

**多項式**
- 係數是降冪。更新延遲的特徵式 `z^{d+1} − z^d + g`，d = 2 時寫成 `polyRoots([1, -1, 0, g])`。
- 前導零會被去掉，尾端的零變成 `z = 0` 的精確根。
- 重數 m 的重根只能準到約 `ε^{1/m}`（三重根約 1e-5），這是數值上無法避免的。

**統計**
- `variance` 與 `std` 預設 `ddof = 1`。
- `meanCI` 用 Student-t 並假設樣本 iid；雜訊有相關時先用 `effectiveSampleSize` 估有效樣本數。n < 2 時半寬回傳 NaN。
- `wilsonCI` 用於成功率的信賴區間，例如 `P(方向正確)`。
- `autocorr` 是有偏、正規化的（等同 statsmodels 的 `acf(adjusted=False)`）；常數序列回傳全部 NaN。
- `histogram` 與 `np.histogram` 一致：最後一個 bin 包含右端點，`range` 之外的值計入 `.outside`。

**單位與格式**
- `fmtSI` 只對這些單位加 SI 前綴：s、Hz、rad、rad/s、V、A、W、F、H、Ω、J、S、C。例：`fmtSI(976562.5, 'Hz')` 得 `'976.6 kHz'`，`fmtSI(1.5e-12, 's')` 得 `'1.5 ps'`。
- 本身已帶尺度的單位原樣輸出：`'fs'`、`'dB'`、`'dBc'`、`'dBc/Hz'`、`'LSB'`、`'%'`。例：`fmtSI(0.399, 'fs')` 得 `'0.399 fs'`。
- `fmt` 在 `|x| ≥ 1e6` 或 `|x| < 1e-4` 時改用指數形式（例如 `'1.235e6'`、`'7.979e-5'`），並去掉尾端的零。
- 時間與相位的換算只用 `fsToRad(tFs, fOutHz)` 與 `radToFs`，不要手寫 `1e-15`。例：`fsToRad(0.5, 13e9) = 4.0841e-5 rad`，`20·log10(β/2) = −93.80 dBc`。
- `wrap180` 的範圍是 (−180, 180]，所以 `wrap180(−180) = 180`。

**複數**
- `cToString(z)` 產生表格用的文字，例如 `'0.9 + j0.4796'`。

**共通**
- core 不 import React 或 DOM，可以在 Web Worker 內使用。
- 沒有任何矩陣函式會修改輸入。

### 設計決定與補充

`docs/dev-conventions.md` §4 的簽名都有實作，沒有刪減或改名；下列是實作時決定的細節與額外的 export。

1. **較寬的輸入型別**：許多函式接受 `ArrayLike<number>` 而不只是 `number[]`，所以 `Float64Array` 也能直接傳。
2. **額外的 export**（概要簽名沒有列出）：
   - rng：`uniformArray`、`uint32`、`deriveSeed`、`normalizeSeed`、`seedState`、`xoshiro128ss`
   - special：`erfcx`、`normSf`、`betaIncRegPair`、`binomSf`、`studentT*`
   - linalg：`luDecompose`、`cholesky`、`pinv`、`rank`、`dot`／`norm2`／`outer`／`normFro`／`diag`／`clone`／`isSymmetric`、`sortByModulusDesc`
   - poly：`polyTrim`／`polyDer`／`polyMul`／`polyAdd`／`polyFromRoots`／`polyResidual`／`ratvalC`
   - stats：`sum`、`minMax`、`quantiles`、`median`、`effectiveSampleSize`、`covariance`、`correlation`
   - units：`fromDb10`／`fromDb20`、`wrapPi`、`fsToRad`／`radToFs`、`isSiPrefixable`
   - complex：`cAbs2`／`cSqrt`／`cExp`／`cLog`／`cIsClose`／`cToString`
3. **概要簽名沒有規定的順序與形狀**：
   - `eigvals` 與 `polyRoots` 依 `|z|` 由大到小排序；相同時實部大的在前，再依虛部大的在前，所以共軛對的 `+j` 根排在前面。
   - `svd` 回傳 thin SVD（`k = min(m, n)`）。
   - `histogram` 另外回傳 `centers` 與 `outside`。
   - `meanCI` 與 `wilsonCI` 回傳物件（欄位見上面的 API 清單）；`wilsonCI` 的 `level` 預設 0.95。
4. **只有標準常態**：`normPdf`、`normCdf`、`normInv` 沒有平均與 σ 參數，請用 `normCdf((x − μ)/σ)`。
5. **`pinvReg` 經由 SVD 計算**：`V diag(σ/(σ²+λ)) Uᵀ`，而不是去反轉 `AᵀA+λI`。λ > 0 時兩者數學上相同（測試以直接公式核對）；λ = 0 時就是 Moore–Penrose 偽逆。
6. **超過最低要求的精度**：
   - `binomPmf` 用 Loader 的 saddle-point 方法，`n·p` 與 `n·q` 以 double-double 保存。
   - `betaIncReg` 的前置因子用同一種 saddle-point 形式。
   - `eigvals` 使用 EISPACK 的 balancing（含排列），所以三角、defective 與 nilpotent 矩陣也能得到精確的特徵值。
7. **T-id 測試名稱**：core 內也有以 T-id 開頭命名的測試——T04（`special.test.ts`）、T09（`linalg.test.ts` 與 `poly.test.ts`）、T10 與 T18（`linalg.test.ts`），因為這些參考值是純數學的聲明；`scripts/verify.mjs` 會把它們和各章同 ID 的測試一起計入。
8. **負號**：`fmt` 與 `cToString` 使用 ASCII 的 `-`，無限大顯示為 `∞`／`-∞`。

## src/simulation/signal（@/simulation/signal）

### Public API

Everything is exported from '@/simulation/signal' (index.ts barrel).

fft.ts (same sign as NumPy: X[k]=Σx[n]e^{-j2πnk/N}; inverse includes 1/N):
- fft(re: Float64Array, im: Float64Array): void  (in place, any length: radix-2 for powers of two, Bluestein otherwise; twiddle and chirp tables cached per length)
- ifft(re, im): void  (in place, 1/N scaling)
- nextPow2(n): number; isPow2(n): boolean
- fftReal(x: ArrayLike<number>, nfft = x.length): { re, im }  (zero-pads or truncates)
- fftfreq(n, fs = 1), rfftfreq(n, fs = 1), fftshift(x): Float64Array  (same as NumPy)

window.ts:
- type WindowName = 'rectangular' | 'hann' | 'blackmanHarris'
- hann(n, sym = false), blackmanHarris(n, sym = false), rectangular(n), getWindow(name, n, sym = false): Float64Array
  The default is periodic (denominator N), which is what scipy get_window and welch use. sym = true gives the symmetric window (denominator N-1).
- BLACKMAN_HARRIS_4 = [0.35875, 0.48829, 0.14128, 0.01168]
- windowStats(w): { n, sumW, sumW2, coherentGain = Σw/N, enbwBins = NΣw²/(Σw)² }

psd.ts:
- welch(x, fs, opts?: WelchOptions): PsdResult
  Defaults: window 'hann' (periodic), nperseg 256 (clamped to N, with a warning), noverlap = floor(nperseg/2), nfft = nperseg, detrend 'constant', onesided true, scaling 'density'.
- periodogram(x, fs, opts?: PeriodogramOptions): PsdResult
  Defaults: window 'rectangular'. If nfft < N, only the first nfft samples are used, as in SciPy.
- Option types: PeriodogramOptions { window?: WindowName | ArrayLike<number>; nfft?; detrend?: 'constant' | 'mean' | 'linear' | 'none' | false; onesided?; scaling?: 'density' | 'spectrum' }. WelchOptions adds { nperseg?; noverlap? }.
- PsdResult { f, psd: Float64Array; onesided; scaling; units: 'x^2/Hz' | 'x^2'; fs; df = fs/nfft; enbwHz = fs·Σw²/(Σw)²; enbwBins; nperseg; noverlap; nfft; nSegments; window: WindowName | 'custom'; detrend: 'constant' | 'linear' | 'none'; unusedSamples; warnings: string[] }
- toneFit(x, fs, f0, { includeDc = true }?): { f, a, b, amplitudePeak, amplitudeRms, phase, dc, rmsResidual, n, droppedColumns }
  The model is x ≈ dc + a·cos(2πf0n/fs) + b·sin(2πf0n/fs) = dc + A·cos(2πf0n/fs + φ), with φ = atan2(-b, a) and time origin n = 0.
- toneFitMulti(x, fs, freqs: number[], { includeDc }?): { tones: ToneFitComponent[], dc, rmsResidual, n, droppedColumns }
- integratePsd(f, psd, fL, fH): number  (trapezoid rule with linear interpolation at the edges; limits are clamped to the f range; returns 0 for an empty interval; f must be increasing)
- findTones(f, psd, { minProminenceDb = 10, maxTones = 10, lobeHalfWidthBins = 4, fMin?, fMax? }?): DetectedTone[]
  Each DetectedTone is { f, fCentroid, index, peakPsd, prominenceDb, lobe: [lo, hi], power = Σ_lobe psd·Δf, powerDb }, sorted by power, largest first.
- psdToDbcHz(sPhi: number): number | (sPhi: ArrayLike<number>): Float64Array  computes ℒ = 10·log10(S_φ^(1)/2)
- dtftPsdToOnesided(S, fs): number | Float64Array  computes S^(1)(f) = 2·S(e^{jΩ})/fs (validation.md E28)

filter.ts (discrete-time b, a are ascending powers of z^-1; continuous-time b, a are descending powers of s; same as SciPy):
- lfilter(b, a, x, zi?): { y: Float64Array, zf: Float64Array }  (DF-II transposed, normalised by a[0], state length max(len a, len b) - 1, same zi definition as SciPy)
- lfilterZi(b, a): Float64Array  (same as scipy lfilter_zi; throws if Σa = 0)
- class StreamFilter(b, a = [1], zi?) { step(x): number; process(x): Float64Array; reset(); getState(): Float64Array; setState(z); readonly order }
- freqz(b, a, omegas [rad/sample]): Complex[]  computes H(e^{jΩ}) = B(e^{-jΩ})/A(e^{-jΩ})
- freqzHz(b, a, fHz, fs): Complex[]
- freqs(b, a, w [rad/s]): Complex[]  computes H(jω)
- bilinear(b, a, fs, prewarpHz?): { b: number[], a: number[] }  (s = K(1 - z^-1)/(1 + z^-1); K = 2fs by default, or K = 2πfp/tan(πfp/fs) with prewarping; a[0] = 1)
- impulseResponse(b, a, len): Float64Array

corr.ts:
- xcorrAtLag(x, y, lag: int, normalization: 'mean' | 'sum' = 'mean'): number
  R[ℓ] = mean over valid n of x[n-ℓ]·y[n]. Valid n means 0 ≤ n < len(y) and 0 ≤ n-ℓ < len(x). Returns NaN when there is no overlap.
- xcorr(x, y, maxLag, { normalization?, method?: 'auto' | 'direct' | 'fft' }?): { lags: Int32Array, values: Float64Array, counts: Int32Array }
  'auto' switches to the FFT path when work exceeds 4e6.

### 使用注意事項

- 從 `'@/simulation/signal'` 匯入。這些函式是純函式，不依賴 React 或 DOM，可以在 Web Worker 內呼叫。
- 係數約定：
  - 離散時間濾波器（`lfilter`、`StreamFilter`、`freqz`、`impulseResponse`）的 `b`、`a` 是 `z^-1` 的升冪，和 `core/poly.ts` 的降冪相反。
  - `freqs` 與 `bilinear` 的輸入是 `s` 的降冪。
  - `freqz` 的 Ω 單位是 rad/sample（Ω = 2πf/fs）；要直接給 Hz 用 `freqzHz(b, a, fHz, fs)`。
  - block 速率的迴圈，取樣率要用 `f_u` 而不是 `f_s`。
- 範例：把驗算 E44 的 PD 轉移函數離散化：`const { b, a } = bilinear([1, 0, 0], [1, 2*zeta*wn, wn*wn], fs)`，然後 `const pd = new StreamFilter(b, a)`，每個 sample 呼叫一次 `pd.step(x)`。
- PSD 約定：
  - `welch` 與 `periodogram` 預設回傳單邊密度 PSD，單位 x²/Hz；DC 與 Nyquist 不乘 2。
  - `Σ psd·df` 是總功率。`integratePsd(f, psd, fL, fH)` 給出頻帶內的 σ²；例如單位 s²/Hz 的時間誤差 PSD 積分後是 jitter²（s²）。
  - 相位雜訊：`L = psdToDbcHz(S_phi_onesided)`。
  - 若手上是 DTFT 形式的 PSD（`σ² = (1/2π)∫S dΩ`），先用 `dtftPsdToOnesided(S, fs)` 轉換；漏掉會讓 `L(f)` 差 `10log10(fs/2)`（驗算 E28）。
  - 依 dev-conventions §5，每張 PSD 圖都要標示 window、nperseg、ENBW、單邊／雙邊與單位；這些都是 `PsdResult` 的欄位（`window`、`nperseg`、`nSegments`、`enbwHz`、`onesided`、`units`、`df`）。`PsdResult.warnings` 要顯示在 UI。
- 突波與單音量測（規格 §15.5）有三種方式：
  - 整段紀錄的 FFT：`periodogram(x, fs, { window })`。`scaling: 'spectrum'` 時，相干單音在它的 bin 讀到 `A²/2`。
  - Welch PSD：`welch(...)`。
  - 相干單音量測：`toneFit(x, fs, f0)` 回傳 `amplitudePeak`（峰值，不是 RMS）、`phase`（`x ≈ A cos(2πf0 n/fs + φ)`）與 `rmsResidual`。90／110 kHz 邊帶對用 `toneFitMulti`。
  - 相位單音換算成單邊帶 spur 的 dBc：`20log10(A_peak/2)`，等於 `psdToDbcHz(A²/2)`。
- `findTones` 是近似的，結果依賴窗函數。單音功率是主瓣內 PSD bin 的和乘以 `df`（主瓣上限 `lobeHalfWidthBins`，預設 4，適合 Blackman-Harris；Hann 只要 2；補零時要等比例加大）。原始 periodogram 會產生 10–20 dB 突出量的假峰；請用 Welch 加 `minProminenceDb ≥ 15–20`，頻率已知時用 `toneFit`。
- `xcorr` 的正負號：`R[ℓ] = mean_n x[n-ℓ]·y[n]`。正的 lag 表示 y 落後 x；若 y 是 x 延遲 D 個 sample，峰值在 `ℓ = +D`。它不會替你去平均值；平均只在重疊的樣本上取（個數在 `counts`），沒有重疊時回傳 NaN。
- `lfilter` 支援分段濾波：把 `zf` 當下一段的 `zi`。`StreamFilter` 的輸出和 `lfilter` 逐位元相同。把 `lfilterZi(b, a)` 乘上 `x[0]` 可以消除啟動暫態。
- 窗函數預設是 periodic；設計對稱 FIR 時用 `hann(n, true)`。
- 實測效能（Node）：
  - 1M 點、`nperseg = 4096` 的 `welch`：約 28 ms。
  - 2^20 點的 `fft`：約 78 ms。
  - 長度為質數 1,000,003 的第一次 Bluestein 呼叫：約 0.5 s，主要花在建立 plan，之後會快取。
  - 1M 點的 `toneFit`：約 0.1 s。
  - 超過約 1M 點的工作放進 Worker。
- `core/stats.autocorr` 的正規化可能和 `xcorr` 不同；章節文字要寫明用的是哪一個。

### 設計決定與補充

1. `welch` 的 `detrend` 選項在規格與約定中有兩種寫法（`'constant'` 與 `'mean'`），兩者都接受並視為同一件事，結果回報 `'constant'`；另外支援 `'linear'`、`'none'` 與 `false`。
2. `bilinear` 在一個退化情形與 SciPy 不同：當數位分子的首項係數 ≤ 1e-14 時，SciPy 的 `normalize()` 會把它丟掉（並警告），在 `z^-1` 形式下等於把濾波器提前一個 sample；這裡保留完整長度的分子，數學上才是正確的濾波器。只有類比分子在 `s = K` 恰有零點時才會發生，JSDoc 裡有說明。所有測試過的情形都和 SciPy 吻合到 1e-12。
3. 超出 dev-conventions §4 清單的額外項目（都是附加的，不改動列出的簽名）：
   - 結果：`PsdResult` 另外帶有 `scaling`、`fs`、`df`、`enbwBins`、`noverlap`、`nfft`、`nSegments`、`unusedSamples`、`warnings`。
   - 選項：`scaling: 'spectrum'`。
   - 函式：`toneFitMulti`、`lfilterZi`、`freqzHz`、`dtftPsdToOnesided`、`fftReal`、`fftfreq`、`rfftfreq`、`fftshift`、`isPow2`、`getWindow`。
   - `StreamFilter` 另有 `process()`、`getState()`、`setState()`。
   - `xcorr` 另外回傳 `counts`。
4. 雙邊 PSD 的輸出順序和 SciPy 一樣是 `fftfreq` 順序（0、正頻率、負頻率）；畫圖或傳給 `integratePsd` 前先 `fftshift`。
5. signal 資料夾內的檔案互相以 `'@/simulation/signal/...'` 別名 import；從 core 只 import `'@/simulation/core/complex'`。
6. `testSignals.ts` 是只給測試用的輔助檔，不從 barrel 匯出。

## src/simulation/models：pll / dsm / dtc / blockLms

### Public API

pll.ts. Ω is always in rad/sample. Discrete-time b and a are ascending powers of z⁻¹; continuous-time coefficients are descending powers of s.
- Continuous-time prototype:
  - ctLoopCoeffs({zeta,wn}) → {L,Hpd,T}
  - ctLoopGain, ctHpd and ctT, each (omega, {zeta,wn}) → Complex. omega and wn are in rad/s, or both normalised with wn = 1.
  - ctBandwidth3dB({zeta,wn}) → ω_3dB of T(s). For ζ = 0.7 this is 2.04895·ω_n.
  - wnFromBandwidth3dB(w3, zeta).
- designDtLoop({ wnTs | wn+fs | fbw+fs, zeta, loopDelay?=0, method?='dpll'|'bilinear' }) → DtLoopDesign {method, fs, wnTs, zeta, loopDelay, Kp, Ki, L, Hpd, T: {b,a}, poles: Complex[], spectralRadius, stable, warnings}. The result is cloneable.
- loopFreqResponse(design, omegas) → {L, Hpd, T: Complex[]}.
- createHpdFilter(design) and createTFilter(design) → StreamFilter. Its state persists across blocks.
- Error-path kinds: ERROR_PATH_KINDS = ['identity', 'single_tone', 'fir', 'first_order_hp', 'type2_dt', 'iir'].
  - Types: ErrorPathParamsMap (snake_case keys, the same as the §15.3 JSON), ErrorPathSpec, ErrorPathKind.
  - singleToneFir(mag, phiRad, omega) → 2-tap FIR.
  - errorPathTransfer(spec) → {kind, b, a, description}. Cloneable.
  - errorPathFilter(kind, params) → {kind, b, a, step, reset, freq(Ω), getState, setState}. Not cloneable.
- Correlation C:
  - corrSingleTone({amplitude, magnitude, phaseRad, omega, delay?}). At Ω = 0 or π it uses the doubled formula (E46).
  - corrFromPsd({omega grid, sxx (two-sided DTFT PSD), h: Complex[] | {b,a}, delay?}). Uses the trapezoid rule; a grid starting at ≥ 0 is treated as half of a real-symmetric spectrum.
  - corrEmpirical(x, u, D), equal to xcorrAtLag.
  - corrFromSequence({x, h, delay?, skip?}).
  - corrFromAutocorr(h, rx(lag), D).
  - ar1Psd and ar1Autocorr.
  - crossResponse(h, hHat, omega), which gives H·conj(Ĥ) for filtered-x mismatch (E45).
  - correlationC = {singleTone, fromPsd, empirical, fromSequence, fromAutocorr} (aliases).
- polarityMarginDeg(thetaDeg) and magPhaseDeg(z).

dsm.ts
- Types: DsmKind = 'first_order' | 'mash111'; CodeNormalization = 'none' | 'zero_mean' | 'unit_rms' | 'standardize'.
- quantizeFcw(frac, bits=20, dither) → {M, K, fracEff, warnings}.
- class DsmStream(opts, rng?): step() returns y and updates .residue, .quantError and .input. Also has reset().
- runDsm({kind, frac, bits?, length, dither?, seed?, initialState?, normalization?}) → DsmResult {y, residue [T_vco], quantError (y − in/M), code (normalised residue), normalization, period, yRange, residueRange, K, M, fracEff, warnings}. Worker-callable.
- Statistics and normalisation:
  - codeStats(x) → {n, mean, meanSquare, rms, std}.
  - normalizationParams(stats, mode).
  - normalizeCode(x, mode).
- Periods:
  - detectPeriod(seq, {start?, maxPeriod?, tol?, minRepeats=2}): KMP in O(n) when tol = 0.
  - firstOrderPeriod(K, bits) = M/gcd(K, M).
- Spectra:
  - dsmNoiseTheory(kind, f, fs, 'quant_error' | 'residue').
  - dsmSpectra(res, fs, welchOpts) → {quantError, residue: PsdResult, theory…}. Default window is Hann, nperseg 4096.
  - psdSlopeDbPerDecade(f, psd, fLo, fHi).
  - analyzeDsm({options, fs, welch?, slopeBand?}). Worker-callable.

dtc.ts. Delays are in fs and codes in LSB.
- Types: DtcParams {gainFs, offsetFs?, c2?, c3?, inlLutFs?, inlLutCodeMin?, bits?, signed?, rounding?: 'nearest' | 'truncate'}; DtcNonlinearity.
- Codes: dtcCodeRange(bits, signed), roundCode, quantizeDtcCode(code, p) → {code, saturated}.
- Mapping: dtcMapping(code, p) (no quantisation), dtcDelayFs(code, p) (quantise, saturate, then map), dtcIdealCode(delay, p).
- Bulk: dtcTransfer(codes, p) → {delayFs, codes, saturationCount}; dtcTransferRun({codes, params}) is the worker version.
- dtcNonlinearityFs(x, {offset_fs, c2, c3}) gives the nonlinearity on the normalised code.
- dtcInlDnl(p) → endpoint-fit INL and DNL.

blockLms.ts
- BlockLmsConfigSchema (zod). Types: BlockLmsConfig (output), BlockLmsConfigInput (every field optional), SeededPattern, BlockLmsErrorPath.
- parseBlockLmsConfig(json | jsonString) → {ok, config | null, errors: string[]}. Messages are in Traditional Chinese as 'path：msg'.
- SPEC_15_3_EXAMPLE is the verbatim spec JSON. DEFAULT_BLOCK_LMS_CONFIG is that JSON with the extension defaults filled in.
- Constants: MAX_TOTAL_SAMPLES = 2^28, MAX_TRACE_POINTS = 2^21, ANALYTIC_SAMPLES = 2^17, MEAN_FIELD_SAMPLES = 2^14, DIVERGENCE_LIMIT_FS = 1e12.
- runBlockLms(configInput) → BlockLmsResult with these fields:
  - config
  - blocks {w, wPhys: length K+1; G: length K}
  - trace {n, x, u = H{x}, e, q, xRef}
  - metrics {meanW, stdW, meanWPhys, bias, mse, settlingBlock | null, saturationCount, wrapCount, limitCycleCount, limitCyclePeriod, sigmaWRatio, biasPred, diverged, divergenceBlock, meanG}
  - analytic {Kq, Cest, K, g, p, stableMean, rhoMean, gCritical, sigmaWPred, sigmaEta2, pmDeg, fuHz, f3dbHz, enbwHz, tauBlocks, wStarLinear, wStarMeanField, slopeMeanField, gMeanField, Ex, Ex2, ExRef, ExRef2, statsSamples, normalization}
  - warnings, assumptions, modelLevel ('L1' | 'L2' | 'L5'), units
- analyzeBlockLms(configInput) → {config, analytic, warnings, assumptions, modelLevel}. No Monte Carlo; meant for fast UI updates.
- runBlockLmsMonteCarlo({config, runs?=8, seeds?}) → {seeds, perRun {meanW, stdW, bias, settlingBlock, diverged}, meanW {mean, lo, hi}, pooledStdW, wMean, wStd, analytic, warnings}.
- generateCodePattern({pattern, length, seed, normalization?}) → {code, raw, normalization}. It reproduces the code the Lab simulation uses exactly.
- createCodeSource(pattern, rng) → {fill(buf, off, cnt)}.
- createZigguratNormal(rng) → () => N(0,1).

The worker-callable functions take one cloneable params object and return cloneable results: runBlockLms, analyzeBlockLms, runBlockLmsMonteCarlo, generateCodePattern, parseBlockLmsConfig, runDsm, analyzeDsm, dtcTransferRun, designDtLoop, errorPathTransfer, corrFromPsd, corrSingleTone and corrFromSequence.

### 使用注意事項

**單位與約定**
- Ω 一律是 comparator 速率 `f_s` 上的 rad/sample。不要把 Ω 代進 `ctHpd` 或 `ctT`（E44）。離散時間的相位與極性分析請用 `designDtLoop` 搭配 `loopFreqResponse`，或 `errorPathTransfer` 搭配 `freqz`。
- 規格 §6.1 的例子是 `ctHpd(0.3, {zeta: 0.7, wn: 1})`，回傳 `−0.0815 + j0.0376`；E44 的 DPLL 相位在 `pll.test.ts` 重現。

**Worker 用法**
- `errorPathFilter` 與 `createHpdFilter` 回傳帶方法的物件，不能跨 worker 邊界；改送 `errorPathTransfer(spec)`（回傳 `{b, a}`）或 `designDtLoop(spec)`。
- 在 worker 內跑一組設定：`SimWorkerClient.run('blockLms', 'runBlockLms', partialConfig)`。缺的欄位用規格 §15.3 的預設，輸入不合法時丟出多行的繁體中文 `Error`。
- UI 以 `parseBlockLmsConfig(text)` 驗證 JSON，並把 `errors[]` 原文顯示。
- 不要修改 `DEFAULT_BLOCK_LMS_CONFIG`；用 spread 或 `structuredClone`。

**相關係數 C 的輔助函式**
- `corrFromPsd` 要的是雙邊 DTFT PSD（`σ² = (1/2π)∫S dΩ`），不是 Welch 的單邊 x²/Hz；先用 `dtftPsdToOnesided` 對應轉換（E28）。
- 從 0 開始的頻率格點視為 [0, π]、偶對稱。
- 單音用 `corrSingleTone`，它在 Ω = 0 或 π 已經套用兩倍公式（E46）。

**結果的形狀與讀法**
- block 層級的序列：
  - `blocks.w` 的長度是 `num_blocks + 1`，`w[0] = w0`。
  - 第 k 個 block 用 `wPhys[max(0, k − d)]`，d 是更新延遲。
  - `G` 是平均 G（無因次），sum 模式下是總和。
- 指標：
  - 所有 metrics 都取後半段 block。
  - 若從未停在 4σ 帶內，`settlingBlock` 為 null。
  - NaN 表示未定義，例如迴路不穩或 σ_v = 0 時的 `sigmaWPred`。`JSON.stringify` 會把 NaN 變成 null，匯出報告時要處理。
- 解析增益：
  - `analytic.K` 是每個 sample 平均 G 的斜率 `K_q·C`，遇到 unipolar bug 時減半。
  - `analytic.g` 另外包含 sum 模式的 ×N。
  - `pmDeg = 90° − (2d+1)·asin(g/2)`。
  - `f3dbHz` 與 `enbwHz` 只在 d = 0 時給出；E27 說沒有 −3 dB 點的情形為 NaN。
- 固定點：
  - `wStarMeanField` 是對實際 code 序列與路徑、高斯雜訊下的精確 mean-field 固定點（考慮 E01／E03），和 MSE 類的線性化值 `wStarLinear` 不同。
  - Analytic 對 Monte Carlo 的交叉比對用 `metrics.biasPred` 對 `metrics.bias`；σ_w 用 `metrics.sigmaWRatio`。
- 警告：
  - 規定的警告字句逐字輸出：`'C ≤ 0：更新極性錯誤，正 learning rate 會使平均誤差發散'`、`'g ≥ 2：一階模型不穩定'`、`'gm_mode=sum 時有效增益放大 N 倍'`。
  - 另外還會對這些情形發警告：`C ≈ 0`、更新延遲造成的不穩、σ_v = 0、`H_PD(1) = 0` 的 DC 抑制（E03）、預測偏差、`Ĥ ≠ H`、LSB 遠大於 σ_w、飽和與 wrap 事件、limit-cycle。
  - 全部警告都傳給 `ExperimentShell`。

**定點實驗與 code 序列**
- `quantize_physical = true` 是 L5 模型；`limitCyclePeriod` 與 `limitCycleCount` 只在這個模式計算。
- 例：σ_v = 0、a = 3.05、μ = 0.05 時，w 在 3.0 與 3.125 fs 之間以週期 2 來回切換，平均 3.0625 而不是 3.05，是 §13 很好的示範。
- 要畫出 Lab 實際用的 code，呼叫 `generateCodePattern({pattern, length, seed, normalization})`。`runDsm` 用另一條 dither 序列，種子是 `createRng(seed).fork('dsm-dither')`。
- DSM 的餘數單位是 `T_vco`（VCO 週期）：`residue = Σ(y − in/M)`，嚴格有界。一階 DSM 初始狀態為 0 時餘數落在 (−1, 0]；MASH 的 `|r| < 2`。
- PSD 圖：`dsmSpectra` 與 `analyzeDsm` 回傳的 `PsdResult` 帶有 window、nperseg、ENBW、單邊旗標與單位欄位，符合 dev-conventions §5 的標示規則。

**T-id 與效能**
- 以 `'Txx:'` 開頭命名、涵蓋的 T-id：T06 與 T07（`pll.test.ts`、`blockLms.test.ts`）、T13（`blockLms` 的 Monte Carlo 測試）。
- `runBlockLms` 約 35 ns／sample。掃描與 Monte Carlo 時傳 `record.sample_trace_blocks: 0`。每次 Monte Carlo 都會重做正規化的預掃描，8M 個 sample 約 0.1 s。

### 設計決定與補充

1. **MASH 1-1-1 的斜率**：原本要求 `y − frac` 在低頻約 40 dB/dec，這在數學上不對：`y − in/M = −(1−z⁻¹)³·s3/M`，斜率是 60 dB/dec。DTC 的相位餘數（累積誤差）是 `−(1−z⁻¹)²·s3/M`，才是 40 dB/dec。Python 實測 59.7 與 39.8 dB/dec，測試斷言的是這兩個正確的值。
2. **DT 迴路方法**：預設採驗算 E44 的直接 DPLL 差分方程式：`L(z) = (Kp + Ki/(1−z⁻¹))·z^{−(1+d)}/(1−z⁻¹)`，`Kp = 2ζω_nT_s`、`Ki = (ω_nT_s)²`；迴路延遲明確，`h_PD[0] = 1`。另提供 bilinear（Tustin）變體做比較。
3. **Comparator 雜訊產生器**：`blockLms` 用區域的 Ziggurat（定義在 `blockLms.ts` 的 `createZigguratNormal`，建立在 `createRng(seed).fork('comparator-noise')` 的 `rng.uint32()` 上）產生雜訊，而不是 `rng.normal()`。
   - `rng.normal()` 每個 sample 約 35 到 50 ns，主導了執行時間；Ziggurat 讓整個模擬約快一倍。
   - 結果仍完全由 seed 決定，並通過 KS、動差與尾端測試。
4. **Sum 模式用平均模式的 μ（g = 326.8，極點 −325.8）**：模擬的 w 在數值上不會發散，因為 sign-LMS 的 `|G| ≤ N`；它會落在幾萬 fs 的有界週期 2 振盪。測試斷言的是這個行為、解析上的不穩，以及專屬的警告，而不是數值發散。發散偵測（`|w| > 1e12 fs`）仍保留作為安全網。
5. **`unipolar_unmapped_bug`**：code 零平均（預設 iid ±1）時，這個 bug 只會讓增益減半，σ_w 與固定點不變；只有 `E[x_ref] ≠ 0` 才出現偏差。所以負面測試用平均 0.5、`normalization: 'none'` 的高斯 code，結果 `w* ≈ 63.23 fs` 而不是 3 fs，Python 的 mean-field 也確認。
6. **Schema 的擴充**：
   - `code_normalization`：加入 `'standardize'`。`'unit_rms'` 讓 `E[x²] = 1` 但不去除平均，這樣 §11.1 的 offset 效應才看得到；統計取整段紀錄。
   - `gain_register`：加入 `lsb_fs`（預設 0.125 fs，對應 E13 的 `gain_lsb_fs`）與 `signed`（預設 false）。`quantize_physical` 為 false 時完全不做暫存器量化；為 true 時，更新量與物理 code 用同一種捨入模式。
   - Regressor 模式：raw 模式忽略 `gm_code_delay_samples` 並警告；filtered 模式下延遲 D 套用在 `u_f`。
   - `filtered_x_model`：`{path: 'same_as_path' | errorPath, gain_mismatch, extra_delay_samples}`。
   - Pattern 參數：DSM 類 pattern 取 `{frac, bits, dither, signal: 'residue' | 'quant_error', initial_state}`；gaussian pattern 取 `ar1`。
   - 新欄位：`'iir'` error-path 種類，以及 `mode` 欄位（自由字串）。
7. **Error-path 參數的 key 風格**：`pll.ts` 的 error-path 參數 key 用 snake_case（`magnitude`、`phase_deg`、`omega`、`taps`、`pole`、`wn_ts`、`zeta`、`loop_delay`、`method`、`b`、`a`），和 JSON 的 `pll_error_path.parameters` 完全相同，設定可以直接傳進去；`pll.ts` 的其餘部分是 camelCase。
8. **DSM dither 的定義**：LSB dither `d ∈ {0, 1}` 加在第一級輸入，平均因此偏移半個 LSB（`fracEff = (K+½)/M`）；餘數是對加了 dither 的輸入量的，所以仍嚴格有界。
9. **仍留在 models 的通用工具**：Ziggurat 常態（`blockLms.ts`）、`detectPeriod` 與 `psdSlopeDbPerDecade`（`dsm.ts`）、`codeStats`（`dsm.ts`）目前都定義在各自的模型檔內，沒有放進 `core`／`signal`；要在別的模型使用時從該檔 import。

## src/components（@/components）與 src/workers（@/workers）

### Public API

Import everything from '@/components'. Importing it also loads components.css.

MATH / DIAGRAMS
- Tex({ children: string }) and TexBlock({ children: string; id?: string; label?: ReactNode }). TexBlock uses display mode and shows the "(F-x.y)" badge; the DOM anchor is id="formula-F-x.y". Both are memoized.
- renderTex(src, displayMode): string
- Mermaid({ chart: string; caption?: string; ariaLabel?: string }). Loads mermaid lazily with securityLevel 'strict'. Renders are queued one at a time with unique ids. It re-renders when the theme changes (one 'base' theme whose colours come from the design tokens; see mermaidTheme.ts). A parse error shows a danger callout.

PLOT
- Plot({ data: Plotly.Data[]; layout?; config?; height?=360; title?; csvName?; xLog?; yLog?; caption?; ariaLabel?; className? })
  - Lazy-loads Plotly, updates with Plotly.react, resizes via ResizeObserver, and calls Plotly.purge on unmount.
  - Plot loads `plotly.js-cartesian-dist-min` (2D traces only: scatter / bar / histogram / heatmap; 1.39 MB raw / 0.47 MB gzip instead of the full bundle's 4.67 / 1.42 MB). Import types from `'plotly.js-cartesian-dist-min'` and mock it in tests with `vi.mock('plotly.js-cartesian-dist-min', …)`; `src/components/plotlyBundle.test.ts` pins what the bundle must contain (API functions, icons, every trace type used in src).
  - Modebar: zoom, pan, reset, plus 下載 PNG / 下載 SVG / 下載 CSV. It floats inside the plot at the top-right and appears on hover (always visible on touch devices, in a 28 px strip above the plot). When the legend is above the plot, Plot sets `--c-plot-top` on the `.c-plot-gd` element to the computed top margin (`_fullLayout._size.t`, legend included) so the modebar sits at the top of the data area instead of covering the clickable legend; with an inside legend it stays at the paper top (0).
  - xLog/yLog drop ≤0 points and show "已略去 N 個 ≤0 的點（log 軸）". Log axes label only the powers of ten (`dtick: 1`) and keep the 2…9 minor gridlines without labels.
  - Legend: ≤ LEGEND_INSIDE_MAX (3) legend entries → inside the plot area on a semi-transparent `--surface`, in the first top corner that holds no data (`pickLegendCorner`: top-right, else top-left; the corner box is LEGEND_CORNER_FRACTION = 30 % of the data range in each direction, log axes compared in log10, a caller `xaxis.range` / `yaxis.range` is used when given). When both top corners hold data (a curve converging to the top edge, a full-width reference line), when the estimated legend width exceeds 40 % of the plot width (phones), or when a trace uses a secondary axis / is a heatmap, the legend goes above the plot instead. More than 3 entries → horizontal above the plot. A caller `layout.legend` that sets orientation / x / y / xanchor / yanchor always starts from the "above" base (the yanchor:'top' fix for y ≤ 0 still applies). `legendPlacement(opts)` returns the resolved placement.
  - Log axes (xLog / yLog): minor gridlines at 2…9 without labels; the major tick spacing follows the span in decades (`logAxisDtick`): ≥ LOG_POWER_TICKS_MIN_DECADES (1.7) → powers of ten only (dtick 1), 1–1.7 → 1, 2, 5 ('D2'), < 1 → Plotly's automatic linear-style ticks. The initial span comes from the data (`logSpanDecades`, or the caller's axis `range`); on zoom (`plotly_relayout`) Plot re-evaluates the visible span and calls `Plotly.relayout` with the new dtick, so a zoomed-in decade still has tick numbers. Axes where the caller sets dtick / tickvals / tickmode / nticks are left alone.
  - Colour-vision redundancy: from the 4th trace on, scatter traces without `line.dash` get dash / dot / dashdot in turn (`applyDashCycle`); traces with an explicit dash, `line.width: 0` or markers-only mode are left alone.
  - Lazy rendering (wave 1, performance[1]): Plotly is loaded and `Plotly.react` is called only once the figure is within PLOT_NEAR_MARGIN (700 px) of the viewport (IntersectionObserver); the fixed-height "圖表載入中…" placeholder keeps the layout stable. Once a page contains a Plot that is not yet near, Plotly is prefetched in `requestIdleCallback` (fallback: 1.5 s timer) so the first scroll-to-chart draws immediately. `beforeprint` and the registry `capture` (HTML report) force rendering; `capture` awaits the first draw (15 s cap). jsdom has no IntersectionObserver, so tests render immediately. `scripts/screenshots.mjs` scrolls each `.c-plot-gd` into view and waits for `.main-svg` before a `plot:N` / `exp:N` shot.
- loadPlotly(); PLOT_NEAR_MARGIN
- PlotRegistryProvider({ registry?, children }), createPlotRegistry() → { register, captureAll(): Promise<{ plots: { title, dataUrl }[]; failed: string[] }>, size }, usePlotRegistry()
- Pure helpers: filterLogData(data, xLog, yLog) → { data, dropped }; buildThemedLayout(tokens, { height, xLog?, yLog?, layout?, legendEntries? }); buildExportLayout(layout, tokens, title?); tracesToColumns(data) → CsvColumns; mergeDeep(a, b); applyDashCycle(data); withAlpha(hex, alpha); DASH_CYCLE; LEGEND_INSIDE_MAX

CONTROLS
- ParamControl({ label; ariaLabel?; value; onChange; min; max; step?; unit?; log?; hint?; reg?; digits?=6; integer?; clampOnBlur?; allowOutOfRange?; disabled?; id? })
- SelectControl<T extends string | number>({ label; value: T; onChange(v: T); options: (T | { value: T; label: string; disabled? })[]; hint?; reg?; ariaLabel?; disabled? })
- ToggleControl({ label; value: boolean; onChange; hint?; reg?; ariaLabel?; disabled? }) — a checkbox with role="switch".
- CaseSelector({ cases: UseCasesResult<P>; label? })
- parseNumberInput(s): number | null; roundSig(x, sig); formatInput(x, digits)

TAGS / LAYOUT
- ClaimTag({ kind: 'exact' | 'approx' | 'research' }) shows 精確｜指定模型 / 近似｜需驗證 / 研究假說／延伸.
- ModelLevel({ level: 'L0'..'L6'; showName? }) with a tooltip from the spec §15.1 table.
- SourceTag({ kind?: 'illustrative' | 'simulation' | 'literature' | 'measured' }), default 'illustrative'.
- Callout({ kind?: 'info' | 'warn' | 'danger' | 'ok'; title?: ReactNode | null; children }). Danger uses role="alert".
- Section({ kind: 'intuition' | 'diagram' | 'formula' | 'example' | 'explore' | 'assumptions'; title?; level?: 2 | 3 | 4 (default 3); id?; children }). Each kind has an icon and the label 直覺 / 圖 / 公式 / 範例 / 探索 / 注意假設.
- Derivation({ title; derivation: ReactNode; symbols?: { symbol: TeX string; meaning; unit? }[] | ReactNode; units?: Record<string, string> | ReactNode; assumptions?: string[] | ReactNode; level?; claim?; formulaId?; defaultOpen? }). Tabs: Derivation / Symbols / Units / Assumptions / Model Level; only tabs with content are shown.
- MetricTable({ rows: MetricRow[]; caption? })
  - MetricRow = { name; value: number | string | null; unit?; formulaId?; claim?; analytic?; tolerance?; toleranceMode?: 'abs' | 'rel'; digits?; note? }
  - evaluateMetric(row) → { delta?, relDelta?, pass? }
- TestBadge({ id: 'T01'.. }) shows verified / partial / fail / pending, with test names in the tooltip. 'verified' appears only when status === 'pass'. Also getTestStatus(id).
- ModeGate is re-exported from '@/app/settings'.

EXPERIMENT SHELL
- ExperimentShell(props): { id; title; level; claim?; source?='illustrative'; tests?; description?; assumptions: string[]; controls; children; params: Record<string, unknown>; seed?; onSeedChange?; units?; metrics?: MetricRow[]; warnings?: string[]; crossCheck?: { analytic | monteCarlo | fixedPoint: CheckStatus | { status, note? } }; actions?: { onReset?, onStep?, onRun?, onRunToConvergence?, onStop?, onFreeze?, running?, frozen?, runKind?: 'compute' | 'animate', progress?: { done, total, unit? }, onSkipToEnd? }; exportData?: () => Record<string, ArrayLike<number | string | null>>; presets?: { name, params, description? }[]; onLoadPreset?(p); headingLevel? }
  - CheckStatus = 'ok' | 'mismatch' | 'not-implemented' | 'n/a'
- Run actions (types.ts `ExperimentActions`; `ExperimentShellActions` is an alias):
  - `runKind`: `'compute'` (default; Worker or synchronous computation, the result arrives at the end) or `'animate'` (fixed-rate step-by-step playback, e.g. Ch01 LMS Playground at 350 ms/step, Ch04 Signal Flow at 300 ms/step ≈ 2 min). With `'animate'` the Run button always shows its progress, a "跳到結尾" button appears next to it when `onSkipToEnd` is given (disabled once `progress.done >= progress.total`), and on phones pressing Run scrolls to the results immediately because they change from the first step (compute waits for the result).
  - `progress: { done, total, unit? }`: draws a determinate bar (`role=progressbar`, `aria-valuenow`, `aria-valuetext` = `progressText(progress, runKind)`, e.g. 「112/408 步」) and appends 「（112/408 步）」 to the Run button; compute shows both only while `running`, animate also when stopped halfway (`done > 0`). Without `progress` a running compute shows an indeterminate bar. The unit defaults to 「步」 for animate and none for compute.
  - `onSkipToEnd`: stop the animation and put the cursor/state at the final step. It must reuse the same core as stepping (set the state the stepper would reach, do not write a second fast path), so the final numbers equal the ones reached step by step. Pick `total` so that `done === total` at the final state (steps = states − 1).
  - `ControlGroup({ title, children, defaultOpen?, className? })`: groups controls. With ≤ 12 controls (`CONTROL_COLLAPSE_THRESHOLD`) it is a plain titled block; with more, the whole controls column becomes one `<details>` per group (the first open, the rest collapsed; the user's toggles persist) so a 2–3 screen column gets shorter without an inner scrollbar. Without explicit groups the shell cuts automatically after the first 8 controls (`CONTROL_AUTO_OPEN`, `autoGroupCut`) into 「其餘參數」. Exports: `ControlGroup`, `progressText`, types `ControlGroupProps`, `ExperimentShellActions`, `RunProgress`, `RunKind`.
- Pure export functions:
  - buildExperimentPayload(input, now?) → JSON with keys experiment_id, title, model_level, claim, source, tests, status, seed, input_parameters, units, metrics (name → value), metric_details, warnings, assumptions, cross_check, app_version, git_commit, generated_at (ISO).
  - buildExperimentReportInput(input, { plots?, data?, notes?, now? }); normalizeCrossCheck(cc?)

HOOKS
- useDebouncedValue<T>(value, ms): T
- usePersistentState<T>(key, initial, validate?): [T, setT]. Every storage access is wrapped in try/catch.
- useCases<P>(initial, { seed?, max? }) → { cases: { id: 'A' | 'B' | 'C'; params; seriesIndex; colorVar }[], activeId, active, setActive, update(patch | fn, id?), addCase(): id | null, removeCase(id), reset(params?), seed, setSeed, canAdd }
- randomSeed(), CASE_IDS
- useThemeTokens() → { text, textMuted, border, surface, accent, series[6], ... }; useDocumentTheme(); cssVar(name, fallback); readThemeTokens()

EXPORT UTILITIES
- downloadText(filename, mime, text, { bom? }), downloadBlob
- toCsv(columns): string — header row; shorter columns padded with empty cells; '\n' line endings; RFC 4180 quoting; formula-injection guard.
- csvPreview(columns, maxRows), csvCell
- buildReportHtml(ReportInput): string — standalone HTML with inline CSS; all text escaped; only raster data:image URLs are embedded. Also escapeHtml, isSafeImageDataUrl.
- fmtNum(x, digits=6), fmtWithUnit, toJsonSafe (keeps NaN/Infinity as strings, converts typed arrays, marks circular refs), prettyJson, fileTimestamp, safeFileName
- APP_VERSION, GIT_COMMIT

WORKERS (import from '@/workers')
- useWorkerTask<P, R>(module, fn, opts?: { restartOnRun?; createWorker?; loader? }) → { run(params: P): Promise<R>; cancel(); running; error; lastDurationMs; mode: 'worker' | 'inline' }
- SimWorkerClient({ createWorker?, loader? }) with run<R>(module, fn, params) → { result, durationMs }, cancel(), dispose(), busy, mode
- WorkerCancelledError, isWorkerCancelled(e)
- dispatch(loader, { id, module, fn, params }) → { id, ok: true, result, durationMs } | { id, ok: false, error: { name, message, stack? } }
- collectTransferables(value), serializeError / deserializeError
- createGlobLoader(globMap, prefix?), loadModelModule, availableModelModules()
- sim.worker.ts is the worker entry point. Types: ModuleLoader, WorkerRequest, WorkerResponse, SerializedError.

### 使用注意事項

GENERAL
- 匯入：`import { ... } from '@/components'`、`import { useWorkerTask, isWorkerCancelled } from '@/workers'`；不要深層 import 元件檔。
- `src/components/Showcase.tsx` 是沒有掛路由的示範，用到幾乎所有元件，圖上的每條曲線都由公式算出。
- TeX 是 JS 字串，反斜線要跳脫或用 `String.raw`：`<Tex>{String.raw`w_{n+1}=w_n+\mu e_n x_n`}</Tex>`。
- `<TexBlock id="F-03.1">` 會建立錨點 `#formula-F-03.1`；`MetricTable` 的 `formulaId` 連到這個錨點。
- `Section` 預設是 h3 標題；章節最上層的段落傳 `level={2}`。

PLOT
- Wrap `data` and `layout` in useMemo; every new array causes another Plotly.react call.
- Typed arrays (Float64Array) work for x and y.
- Plotly cannot read CSS variables. Either let the theme colorway pick colors, or use `useThemeTokens().series[i]` (for useCases: `tokens.series[c.seriesIndex]`).
- Axis titles can be plain strings.
- For PSD plots, use xLog: the f = 0 (DC) bin is dropped and a note is shown automatically.
- A Plot inside an ExperimentShell is registered automatically and its PNG goes into the HTML report.

PARAMCONTROL
- 不合法的值會顯示警告而且不會套用，除非傳 `allowOutOfRange`。
- N 與位元數這類整數，`integer` 搭配 `clampOnBlur`。
- `log` 需要 `min > 0`。對數滑桿給 3 位有效數字；打字輸入的值保留完整精度。
- 暫存器或 behavioral 參數名稱放在 `reg`（例如 `'REG_GMAC_N[15:0]'`）。

EXPERIMENTSHELL
- `warnings` 必須說明原因（例如「C ≤ 0：polarity…」），會以 danger callout 顯示。
- 省略 `crossCheck` 時三欄都顯示「Not implemented」；沒有真的算過就不要標 `'ok'`。
- `exportData` 只在使用者匯出時呼叫，可以丟例外（錯誤會就地顯示）。
- `params` 只放小的純量：它們會出現在摘要、JSON 與報告；陣列放在 `exportData`。
- seed 是 uint32；隨機一律用 `createRng(seed)`（core/rng）。

TESTBADGE
- `TestBadge` 在建置時讀 `src/data/verification-status.json`（`npm run verify` 產生），狀態改變後要重新 build 或等 HMR。只有 `'pass'` 才顯示「verified」；`missing` 顯示「pending」。

HOOKS
- `usePersistentState` 的 key 以 `'lmspll.'` 開頭，物件型別要傳 `validate` 型別守衛。
- `useCases` + `CaseSelector` 提供 A/B/C 並排比較，共用同一個 seed。

WORKERS
- 重運算的純函式放在 `src/simulation/models/<name>.ts`，以具名 export 提供，只收一個可 structured clone 的 params 物件，例如 `export function simulateBlockLms(p: BlockLmsParams): BlockLmsResult`。
- 呼叫：`const task = useWorkerTask<BlockLmsParams, BlockLmsResult>('blockLms', 'simulateBlockLms', { restartOnRun: true })`，再 `task.run(p).then(setRes).catch(e => { if (!isWorkerCancelled(e)) setErr(e) })`。
- 回傳新配置的 typed array：它們的 buffer 會被 transfer，在 worker 內就失效了。
- 不要在模組層級保留可變狀態：cancel 會終止並重建 worker。
- params 與結果不可以有函式或 class 實例；inline 後備路徑刻意套用同一套 structuredClone 規則。
- 模組與函式名稱必須是單純的識別字；`*.test.ts` 不在 glob 內。
- 在 jsdom／vitest 下 hook 自動 inline 執行；hook 的測試可傳 `{ loader }` 注入假的模組。

### 設計決定與補充

以下都是補充或收緊；`docs/dev-conventions.md` §2–§3 列出的 API 沒有被刪除。

1. Plot `data` is typed `Plotly.Data[]`. Plotly.Data is already a union of Partial<...> types, so this is the same as `Partial<Plotly.Data>[]`.
2. Plot titles are drawn as HTML above the chart, not inside the Plotly layout. This avoids overlap with the horizontal top legend and the modebar. Exports (PNG, SVG, report) put the title into the layout and use an opaque `--surface` background so dark-theme exports stay readable.
3. Because of point 2, the PNG button is a custom "下載 PNG" button (Plotly.downloadImage with format png) rather than the built-in 'toImage' button.
4. Plot "下載 CSV" exports the original, unfiltered trace data at full precision. Points dropped for log axes are still included.
5. Plot reads theme colors by watching the `data-theme` attribute on `<html>`, not `useSettings().resolvedTheme`. SettingsProvider sets the attribute in a parent effect, and child effects run first, so reading at the theme switch would get the old colors. Mermaid does use `resolvedTheme` as specified.
6. 元件在 `<SettingsProvider>` 外也能運作：退回預設值而不是丟例外。
7. `ParamControl` 另有 `integer`、`allowOutOfRange`、`ariaLabel`、`disabled` 與 `id`。預設情況下，超出範圍的輸入會顯示「超出合法範圍 [min, max]，未套用」，不會傳給 `onChange`；`clampOnBlur` 會在失焦時夾住並套用；`allowOutOfRange` 則放行並顯示「（仍套用；結果僅供探索）」。數字輸入框是 `type="text"` 並設定 `inputMode`，所以能打 `'1e-5'`、`'0.'`；全形數字與 U+2212 的「−」也接受。
8. `ExperimentShell` 另有 `description`、`headingLevel`、`actions.onStop`（執行中時 Run 按鈕變成「停止」）與 `actions.runKind`／`progress`／`onSkipToEnd`（見上方 Run actions）；`crossCheck` 的項目可以是 `{ status, note }`；`exportData` 可以回傳 typed array；presets 可以有 `description`。
9. `MetricRow` 另有 `toleranceMode`（`'abs' | 'rel'`）、`digits` 與 `note`；`value` 可以是字串或 null。
10. JSON 匯出使用規格 §20.3 的 snake_case key；`metrics` 是「名稱 → 數值」的對照，`metric_details` 帶完整的列。
11. `Derivation` 預設只在 Research 模式展開，Beginner 與 Engineer 預設收合；使用者手動切換優先，`defaultOpen` 可覆寫。
12. 約定清單之外的額外項目：`CaseSelector`、`useThemeTokens`／`cssVar`，以及純函式的匯出工具。
13. `Showcase.tsx` 是活的示範，沒有掛路由。

## golden/（Python golden model 與 vectors）

### Public API

PYTHON PACKAGE golden/lms_pll_golden (pure functions; MC functions take np.random.Generator):
- lms: lms_trace(a,w0,x,mu,steps)->LmsTrace{w,e}; lms_closed_form; sign_error_lms_trace; l2_constant_fit/l1_constant_fit; fixed_x_pole(mu,x)=1-mu x^2; fixed_x_mu_bound(x)=2/x^2; classify_pole(p,tol); mean_mu_bound(Ex2); mean_square_mu_bound(Ex2,Ex4)=2Ex2/Ex4; mean_square_factor(mu,Ex2,Ex4); gaussian_moments; mc_moments; mc_mean_square_factor(rng,mu,n,sampler); draw_regressor(rng,n,'gaussian'|'bpsk'|'uniform'); REGRESSOR_MOMENTS.
- comparator: p_plus(s,sigma); mean_q(s,sigma)=erf(s/(√2σ)); kq(sigma)=√(2/π)/σ; bit_to_bipolar(b)=2b-1; direction_prob_clt(m,N); direction_prob_exact(p,N,rule='split'|'strict'); n_for_target_clt(m,target); n_for_target_exact(p,target,parity='odd'|'even',rule); mc_direction_raw(rng,s,sigma,N,trials)->(pos,ties); block_sum_samples(rng,N,p,size)=2·Bin−N; wilson_interval(k,n,z).
- polarity: wrap180; single_tone_corr(A,|H|,phi,Omega,D)=(A²/2)|H|cos(φ+ΩD); polarity_margin_deg; cal_pole(mu,Kq,C)=1−μK_qC; fir_with_response(|H|,phi,Omega)->2-tap FIR; freq_response(b,a,Omega); tone_corr_time_domain(A,h,Omega,D,periods,period_samples); simulate_block_sign_lms_tone(rng,a,w0,mu,sigma,A,h,Omega,n,blocks,delay,polarity)->δ=a−w per block; best_delay; hpd_second_order(w/wn,zeta); corr_from_psd(Sxx,Hfun,D); ar1_psd; ar1_autocorr; corr_fir_ar1_closed.
- stability: cal_pole(g); cal_pm_deg(g)=90−asin(g/2); loop_gain; cal_pm_numeric(g)->(ωc,PM) by root finding; delay_char_poly(g,d); delay_companion; delay_spectral_radius; delay_critical_gain_closed(d)=2sin(π/(4d+2)); delay_critical_gain_numeric(d); simulate_delay_recursion(g,d,steps); dual_loop_matrix(r,b,c,mu); dual_loop_char_poly; spectral_radius; dual_loop_simplified_mu_max=2(1−r)/(bc); dual_loop_full_mu_range_closed->(lo,hi)=(0,(1−r)/(bc)); stable_interval_numeric(rho_fn,lo,hi); combined_matrix(A,B,C,D,mu).
- mimo: corr2(rho); eig_sorted(R)->(desc values, vectors with first nonzero comp >0); cond_number; mean_lms_poles(R,mu); steps_to_decay(p,frac)=ceil(log frac/log|p|); steps_to_decay_real; simulate_mean_lms; windowed_pe(u,N0,k); onehot_with_global_regressors(P); null_space; preconditioner_ideal(R,Kq,γ); preconditioned_var_closed(γ,Kq,N,λ)=γ/(Kq²Nλ(2−γ)); simulate_preconditioned_lms(rng,R,Kq,N,γ,chains,blocks); jacobian_loop_matrix(J,M)=I+MJ; regularized_update_matrix(J,γ,λ)=−γ(JᵀJ+λI)⁻¹Jᵀ; regularized_poles_closed; finite_difference_jacobian(g_fn,w,deltas); simulate_jacobian_loop.
- bias: discrete_moment(values,probs,k); wstar_linearized(a,values,probs,b,d_fn,u_corr); wstar_cubic(a,c,values,probs); least_squares_gain; sign_lms_mean_gmac(w,a,values,probs,sigma,d_fn,b,encoding='bipolar'|'unipolar'); sign_lms_fixed_point(...) (brentq); offset_gain_bias(b,Ex,Ex2); simulate_block_sign_lms_discrete(rng,...,encoding).
- noise: cal_noise_example(mu,sigma_v,C,N,fs,sigma_eta2=1/N)->{k,g,p,sigma_w,f_u}; sigma_w2_closed(mu,σ_η²,p); coef_noise_tf; coef_noise_psd; bw_one_minus_p; bw_neg_ln_p; bw_exact_3db_closed/numeric; enbw_one_sided_closed/numeric; simulate_block_sign_lms_bpsk(rng,dw0,mu,sigma,N,blocks,chains,polarity=±1,record) [exact Binomial reduction for x=±1]; simulate_block_sign_lms_raw (sample level); var_ci_chi2(samples,z); spur_beta(f_out,At); spur_dbc_small_angle; spur_dbc_bessel(beta); coherent_tone_amplitudes; pm_sideband_dbc_fft.
- quantization: TOGGLE_PATTERN_5; nearest_freeze(target,bits)->(code,err); pattern_mean->Fraction; find_period(seq); quantize_nearest/quantize_floor; ef_quantizer_first_order(w_h:Fraction,steps,bits,r_init,rounding)->EfResult{y,r,v} (exact rational); ef_quantizer_float; line_spectrum(pattern); stochastic_rounding(rng,target,n); bernoulli_code_moments(lo,p); accumulator_bits_required(Bx,N); wrap_twos_complement(v,bits); gmac_accumulate(samples,bits,'wrap'|'saturate').
- optimizer: msd_after_blocks(δ0,p,μ,σ_η²,B); simulate_linear_msd(rng,...); mu_interval_corner(Kmin,Kmax,ε,B)->(lo,hi); optimal_mu_final_rms(δ0,K,σ_η²,B)->(μ*,MSD); optimal_budget_split(δ0,K,NB,N_list).

EXPORTER golden/export_vectors.py: build_vectors()->dict[name,vector]; build_index(); dumps(obj); write_all(out_dir); CLI `python3 golden/export_vectors.py [--check] [--out DIR]`.

VECTOR JSON schema: {id, description_zh, spec_section, inputs, expected, tolerance:{abs?,rel?}, tolerance_overrides?:{key:{abs?,rel?}}, notes}; pass iff |actual−expected| ≤ abs + rel·|expected| elementwise; expected values are numbers / (nested) number arrays / {re,im}; no NaN/Inf. Files: T01..T18.json, delay_bounds, comparator_table, quantizer_first_order, preconditioner_variance, msd_after_blocks, negative_tests, index.json (lists all files).

SCRIPT `scripts/verify.mjs`（Node ESM，無相依套件）：`node scripts/verify.mjs [--no-run] [--strict]`（等於 `npm run verify`）。執行 `npx vitest run --reporter=default --reporter=json --outputFile=outputs/vitest-results.json` 與 `python3 -m pytest golden -q --junitxml=outputs/pytest-results.xml`（環境變數 `PYTHON` 可取代 `python3`；兩邊任一邊失敗仍會繼續；先刪掉舊報告），然後寫入 `src/data/verification-status.json`，格式為 `{generatedAt (ISO), commit (git short 或 'uncommitted'), note (沿用舊值), tests: {Txx: {status: 'pass'|'partial'|'fail'|'missing', ts: {passed, failed, names[]}, py: {passed, failed, names[]}}}}`；印出摘要表、未對應 T-id 的測試數與警告；只有某個 T-id 是 `fail` 時結束碼才是 1（`--strict` 另外把未對應的失敗、測試檔載入錯誤、缺少報告也算失敗）。只有 `golden/` 的 pytest 會對應到 T-id；`analysis/sspll/golden` 另外用 `npm run golden:sspll` 跑。

### 使用注意事項

**怎麼被 verify 計入**
- TS 測試命名為 `it('T05: …')`：T-id 要在 `it()` 自己的標題開頭，寫在 `describe()` 不算。Python 測試命名為 `test_T05_…`。
- 每個 T-id 在兩邊各要有至少一個通過的測試，才會顯示 `pass`；只有一邊是 `partial`。

**讀取 vectors**
- 各章的測試以 `readFileSync(join(process.cwd(), 'golden/vectors', 'T13.json'), 'utf8')` 讀取（`process.cwd()` 是 repo 根目錄）；Verification 頁用 `src/pages/verification/golden.ts` 靜態匯入。
- 比對規則：`|a−e| ≤ (tol.abs ?? 0) + (tol.rel ?? 0)·|e|`；列在 `tolerance_overrides` 的 key 用自己的容忍度。
- 整數類的 key（N 門檻、`blocks_95`、`period`、`ef_cycle`）必須完全相同。
- `golden/README.md` §5 有 TypeScript 範例。

**規格歧義與勘誤**：由 golden 測試確認的規格歧義與勘誤（例如 T05 偶數 N 的平手算法、T14 頻寬的四種定義、§13.4 的量化器週期）寫在 `docs/validation.md` 與 `golden/README.md` §6；負面測試的參考數字在 `golden/vectors/negative_tests.json`。

**TS 端的 Monte Carlo**
- 用 `createRng(seed)`，以 ±4 SE 或 Wilson CI 對照 vectors 裡的解析期望值。
- `x = ±1` iid 且 comparator 雜訊為高斯時，`Σq·x` 恰好是 `2·Binomial(N, Φ((a−w)/σ)) − N`，所以 block sign-LMS 的多條鏈可以快速而精確地模擬（對應 `noise.simulate_block_sign_lms_bpsk`）。

### 設計決定與補充

1. **`verify.mjs` 的 T-id 對應比「T\d\d 出現在名稱任何位置」嚴格**，依 `docs/dev-conventions.md` §6：
   - TS 測試只在**它自己的標題**（不含 `describe`）以 `Txx:` 開頭時才計入；也接受 `Txx/Tyy:`、`Txx, Tyy：` 與全形的 `：`。
   - Python 測試只在函式名稱以 `test_Txx_` 開頭時才計入。
   - 原因：用整串名稱比對時，`describe('linalg：規格 T09 / T10 / T18 參考值')` 會把底下每個測試都對應到三個 ID；`Tags.test.tsx` 裡 `TestBadge T02 → partial` 這類 UI 徽章測試也會被誤算成 T02／T03 的數值驗證。
   - 名稱中的 ID 若在 T01–T18 以外（例如 `Tags.test.tsx` 裡的 T99）會被忽略並警告。
2. `verify.mjs` 在要求的 json reporter 旁邊加上 `--reporter=default`，讓主控台顯示進度；JSON 檔路徑不變。另外多了兩個旗標：`--no-run`（只解析 `outputs/` 內既有的報告）與 `--strict`；失敗測試在 `names[]` 裡加上 ` [FAILED]` 後綴；schema 其餘不變，既有的 `note` 會保留。
3. Vector JSON 多了選用的逐 key 欄位 `tolerance_overrides`（給精確整數門檻與混合尺度的 key 用），以及 `golden/vectors/index.json`；必要的 key 與規格一致。
4. Monte Carlo 結果刻意不放進 vectors（TS 與 Python 的 RNG 不同）。vectors 只放確定性的期望值，TS 端要用信賴區間檢查自己的 Monte Carlo。
5. 負面測試掛在相關的 T-id 下，才會被 verify 計入：
   - 錯誤的 0/1 編碼 → T04
   - comparator 極性反轉 → T06
   - code 沒對齊 → T07
   - 缺乏 PE（ρ=1）→ T10
   - GMAC 的 sum 與 average 縮放 → T13
6. 有些延伸檢查掛在 T-id 下，因為它們測的就是那一列自己的聲明：
   - 以 Monte Carlo 驗證 mean-square 上界 → T03
   - 雙迴路簡化範圍與完整範圍 → T09
   - §10.1 的 preconditioner 範例 → T11
   - 一階 EF 量化器的週期 → T16
   - 正則化偽逆的修正 → T18
7. 其他延伸檢查命名為 `test_S<節>_…`（例如 §8.3 delay 界限 d=0..6、§10.1 preconditioned 變異數、§14 E[δ_B²]、§6.2 multi-frequency 判準）或 `test_NEG_…`（定點 overflow、aliasing、PD 與輸出路徑混淆、錯誤公式偵測、gauge freedom、comparator 飽和）。它們沒有 T-id，verify 會報為「unmapped」。
8. `golden/requirements.txt` 列出 numpy、scipy、pytest。

## 後續新增的共用元件（教學用）

- `@/components` 的教學元件：`CodeBlock`（`source` 為 `?raw` 匯入的原始檔、`region` 擷取 `#region core:<name>`、`lang` 'typescript'|'python'、`title`、`path`、`highlight`、`caption`）、`CodeCompare`（`items: {label, source, region, lang, title?, path?, highlight?, note?}[]`、`layout` 'columns'（預設）|'tabs'、`caption`；寬螢幕並排、窄螢幕分頁；行內 `// ← 差異：…` 自動高亮）、`SymbolTable`（`rows: {symbol(TeX), meaning, unit?(TeX), firstSeen?, note?}[]`、`title?`、`caption?`）、`Quiz`（`title?`, `question`, `options?: {label, correct?}[]`, `answer`）、`Recap`（`title?`, `formulas?: {tex, label?, id?}[]`, `points?: ReactNode[]`）、`Prereq`（`title`, `children`, `defaultOpen?`：可展開的先備知識框）、`StepDerivation`（`steps: {tex, why}[]`, `title?`, `result?`：一步一行 + 理由）。
- `src/simulation/models/lms.ts`（Ch00–Ch03 共用）：`conventionalStep / signErrorStep / signSignStep / huberStep`、`STEP`、`runScalarLms`、`sgn(tie)`、`fixedXPole / fixedXMuMax / classifyPole / POLE_BEHAVIOUR_LABEL`、`meanPole / meanSquareFactor / meanSquareMuMax`、`gaussianLyapunov / gaussianAlmostSureMuMax`、`batchOptima`、`lossValue / averageCost`，皆有 `#region core:*` 可直接以 CodeBlock 顯示（regions：sign, huberPsi, conventionalStep, signErrorStep, signSignStep, huberStep, runScalarLms, fixedXPole, meanSquareFactors, batchOptima）。
- 顯示程式碼的寫法：`import lmsSrc from '@/simulation/models/lms.ts?raw'` → `<CodeBlock source={lmsSrc} region="signErrorStep" path="src/simulation/models/lms.ts" />`。Python golden：`import pySrc from '../../../golden/lms_pll_golden/lms.py?raw'`（相對路徑）。

- **字串內的行內公式**：`mathText(node)` / `<MathText>` / `stripMathDelimiters(text)`（`@/components`）。所有共用元件的字串屬性（ExperimentShell title/description/warnings/assumptions/crossCheck note、MetricRow name/note、MetricTable caption、Plot title/caption、Section/Derivation/Callout/Prereq/Quiz/Recap 標題、CodeBlock/CodeCompare title/caption/label/note）都已自動套用：字串中的 `$...$` 會以 KaTeX 顯示（`\$` 為字面金額符號）。JS 字串記得跳脫反斜線或用 `String.raw`。
  - 無障礙名稱（aria-label、title、aria-valuetext、`<option>`）一律用 `accessibleText(text)`（`@/components`；`speech.ts`）：把 `$…$` 轉成可念的文字（`\mu` → 「mu」、`u_2` → 「u 2」），不用 `stripMathDelimiters`（保留 TeX 原始碼，只用在 id、檔名、程式碼與報告）。含數學的 ReactNode 標籤用 `nodeToAccessibleText(node)`／`nodeHasMath(node)`；`ParamControl`／`SelectControl`／`ToggleControl` 的 `ariaLabel` 可直接傳含 `$…$` 的字串，元件自己套用 `accessibleText`。
- 全域樣式已加 `.katex { position: relative }`：寬表格（`.table-wrap`）內的公式不會再把頁面撐出水平捲軸。

- **帶入手算**：`HandCalc({ def, initialMode?, compact? })`、`texNum(x, sig)` / `texNumP(x, sig)`（負數加括號，代入用）、`checkAnswer`、`randomValues(def, seed)`、`defaultValues(def)`（`@/components`）；型別 `HandCalcDef / HandCalcInput / HandCalcStep / HandCalcResult / HandCalcSolution`（`@/data/types`）；彙整 `ALL_HANDCALCS / handcalcById / handcalcsForPage`（`@/app/handcalcs`，以 glob 收集 `src/chapters/*/handcalcs.ts` 與 `src/pages/*/handcalcs.ts` 的 `HANDCALCS`）。範本：`src/chapters/ch00/handcalcs.ts`。ID 格式 `HC-<章>.<序>`；工具頁與案例頁用兩個字母的代號（`HC-CS`、`HC-DB`、`HC-MD`、`HC-PR`、`HC-RM`、`HC-SO`）。

- **系統地圖**：`SystemMap({ focus: SystemBlock[], caption? })`（`@/components`）— 全站共用的 PLL + LMS 校正系統方塊圖，`focus` 的方塊標成藍色。`SystemBlock` = 'ref' | 'pd' | 'lf' | 'vco' | 'div' | 'fcw' | 'dsm' | 'res' | 'gc' | 'dtc' | 'cmp' | 'align' | 'gmac' | 'scale' | 'acc' | 'qnt' | 'noise'。手排的 SVG（三條泳道、連線只走水平／垂直、不交叉），不經過 Mermaid；架構依 `docs/assumptions.md` §2a：DTC 在 reference 輸入端（REF → DTC → PD）、回授只有 divider，LMS 的輸入 `e[n]` 從 PD 輸出分接、用成對的標籤（`SystemMapWire.tag`）接到 comparator；`systemMapModel(focus)` 回傳純資料 `{ blocks: [{ id, title, sub, lane, focused, x, y, w, h }], wires }`（測試檢查本章主角時用），另有 `SYSTEM_MAP_BLOCKS`、`SYSTEM_MAP_WIRES`、`SYSTEM_MAP_SIZE`。
- **方塊圖外框**：`DiagramFrame`（`Mermaid` 與 `SystemMap` 共用）— DOM 為 `figure.c-mermaid > .c-mermaid-frame > .c-mermaid-svg > svg`＋`button.c-mermaid-zoom`（放大檢視）＋`figcaption`；圖還沒畫好時沒有 `.c-mermaid-svg`。外觀由 `mermaidTheme.ts` 統一（配色來自 global.css 的 `--diagram-*`）。
- **符號表位置**：改放章末（Recap 之後），外層 `id="symbols"`；章首只留一行連結。見 teaching-style.md §5、§8（方塊圖規範）。

- **Mermaid 更新**：`Mermaid` 元件會先以 `sanitizeMermaidSource`（`src/components/mermaidSource.ts`）把單獨的 `+`／`-` 標籤換成「＋」「−」，避免 Mermaid 11 畫出「Unsupported markdown: list」；圖說支援 `$...$`；瀏覽器中接近可視範圍才 render（IntersectionObserver），jsdom 中立即 render。測試工具 `@/components/mermaidTestUtils`：`installMermaidSvgShim()`、`renderMermaidForTest(chart) → { svg, text, nodeCount }`（不從 `@/components` 匯出，只給測試用）。

- **圖內數學的 LaTeX（2026-10-11）**：
  - `Mermaid`：雙引號標籤內的 `$...$` 由 KaTeX 排版（`forceLegacyMathML`；前處理 `mermaidMathDelimiters` 會把每個含公式的標籤合併成單一 `$$...$$`，文字包成 `\text{}`、`<br/>` 多行用 `gathered`）。`renderMermaidForTest(chart)` 回傳 `{ svg, text, nodeCount, mathCount }`（`text` 已去掉 MathML 複本；TeX 語法錯誤會讓它丟出例外）。SVG 會加上 `min-width`（自然寬度的 70%，至少 480px，但不超過自然寬度；`withReadableMinWidth`），窄螢幕在容器內橫向捲動。
  - `Plot`：對 `data`／`layout` 自動套用 `applyPlotMath`（`src/components/plotMath.ts`）：`name`／`text`／`title`／`ticktext`／`hovertemplate`／`texttemplate`／`hovertext`／`label` 等欄位裡的 `$...$` 轉成 Plotly pseudo-HTML（`<i>`、`<sub>`、`<sup>`、Unicode 符號）。可用 `plotMath(str)`／`texToPlotly(tex)` 在測試中檢查轉換結果（不應殘留 `\`、`{`、`}`、`$`）。
  - `ParamControl`／`SelectControl`／`ToggleControl` 的 label／hint／unit 與 `MetricRow.unit` 也支援 `$...$`。

## 2026-10-16 新增的共用元件與 app 層（整站改善第一批）

- **ModePicker**（`src/components/ModePicker.tsx`，由 `PageFrame` 掛在每頁頂端）：localStorage 還沒有 `lmspll.mode` 時顯示一次三卡片選擇器；選了就寫入並消失，「先用 Beginner 看看」也會存成 beginner。**第一次造訪的預設模式是 Beginner**（`src/app/settings.tsx`）；測試若依 Engineer 模式斷言，先 `localStorage.setItem('lmspll.mode', 'engineer')`。`PageFrame` 另在章節頁顯示一行目前模式的提示（`MODE_HINT`）。
- **連結元件**（`src/components/links/`，從 `@/components` 匯出）：HashRouter 下 `href="#id"` 會被當成路由，所以站內**不得再寫 `href="#…"`**（`noRawAnchors.test.ts` 會擋）。`<FormulaLink id="F-05.1">` 本頁有該公式就捲過去並把 `?f=` 寫進網址，否則前往 `/formulas?f=`；`<AnchorLink id="handcalc-HC-14.5">` 是頁內錨點版（`?a=`）；`<ChRef ch="05" sec="§5.3">` 是章節交叉參照（`07b` → 案例頁；不存在的章只顯示文字）；`<AnchorDeepLink/>`（`PageFrame` 已掛）讓貼上的 `?f=`／`?a=` 網址在頁面載好後捲到目標。
- **Plot 延後載入**：見上方 Plot 一節（接近可視範圍才載入 Plotly；報告擷圖與列印會強制渲染）。
- **ScrollRegion**（`src/components/ScrollRegion.tsx`）：會橫向捲動的表格／程式碼用它包，內容真的放不下時才成為鍵盤可聚焦的區域（`MetricTable` 與 `CodeBlock` 已用）。
- **app 層**：`src/app/lazyRetry.ts` 在 lazy chunk 載入失敗（部署後舊 hash）時重試一次、再失敗就以 sessionStorage 守門做一次整頁重載；`index.html` 的行內腳本在第一次繪製前就套用 `data-theme`（深色不再閃白）；`Layout` 有 skip link（按鈕，聚焦 `<main id="main">`）、換頁時聚焦 h1 並以 role=status 播報、手機抽屜支援 Esc／scrim／inert；`src/app/navigation.tsx` 提供換頁資訊。
- **即時播報**：`ExperimentShell`（執行中／完成：N 個指標已更新；M 則警告）、`HandCalc`（對答案結果）、`Quiz`（作答結果：答對了／再想想看）各有 sr-only 的 `aria-live` 區。播報文字不放 LaTeX 也不用 Unicode 拼數學（各章的「KaTeX 以外的可見文字」測試會檢查）。
- **審查腳本**：`scripts/screenshots.mjs` 的 `--mode` 預設改為 beginner（和第一次造訪相同）；`scripts/check-bundle-size.mjs` 與 `scripts/verify-status-check.mjs` 在 CI（`.github/workflows/ci.yml`、`verify-status.yml`）使用。

- **PageOutline／BackToTop**（`src/components/PageOutline.tsx`、`BackToTop.tsx`、`PageOutline.css`；`PageFrame` 在頁首之後掛一個，各章不用做任何事）：
  - 目錄項目由頁面裡的 `h2` 自動產生：h2 自己有 id 就用它；沒有就用最近的祖先 `section[id]`（目標是那個 section）；再沒有就依標題文字產生 `h-<slug>`（`slugify`，NFKC、小寫、最長 48 字元，撞名加 `-2`）並寫到 h2 上。模式選擇器、目錄自己與放大檢視裡的 h2 不算；少於 `OUTLINE_MIN_ENTRIES`（3）節的頁面不顯示。
  - 最上面四個捷徑從 `.c-exp`／`.c-handcalc`／`.c-quiz`／`#symbols` 數出來（沒有 id 的元素會補 `exp-1`、`handcalc-1`…）：實驗（N）、手算（N）、思考題、符號表；按一下跳到「目前位置之後的第一個」，到底了回到第一個。
  - 版面由 `article.page[data-outline]` 表示：`'column'`（視窗 ≥ 1672 px，`OUTLINE_COLUMN_MIN_WIDTH` = 側欄 288 + 內容欄 padding 64 + 內容欄 1080 + 間距 24 + 右欄 200 + 捲軸 16）是右側 200 px 的 sticky 欄，含 scroll-spy 與「這一節讀了幾 %」；其餘寬度 `'dock'` 只有右下角的「目錄」鈕（打開底部抽屜，≥ 901 px 是右下角的面板）。內容欄不可低於 1080 px，所以寬度不夠就不擠內容欄。`BackToTop` 在同一個浮動列裡，捲過 1.5 個視窗才出現。
  - 點項目用 `links/anchor.ts` 的 `revealAnchor`（捲過去、展開祖先 `<details>`、聚焦、短暫標示），並用 `replaceState` 把 `?a=<id>` 寫進網址（`AnchorDeepLink` 載入時還原）；`href` 是真的路由網址，中鍵、複製連結都能用。
  - `main [id] { scroll-margin-top: calc(var(--topbar-h) + 16px) }` 現在由 `PageOutline.css` 提供，所有頁內跳轉目標（目錄、`?a=`、鍵盤聚焦）共用，章節與頁面的 CSS **不需要也不應該**再寫自己的 `scroll-margin-top`（第二批已全部刪掉）。
  - 要拍目錄欄的截圖：`scripts/screenshots.mjs --viewport xwide`（1720×950）；一般的 `desktop`（1280）與 `wide`（1600）看到的是 dock。
- **列印**（`src/styles/print.css`、`printPrep.ts`）：一章印出來是隱藏頁面外框（頂列、側欄、目錄、搜尋、浮動按鈕）、強制淺色主題、所有收合內容（`<details>`、推導框、思考題解析）都展開的版本。新增 `position: fixed` 的元素要加 `class="no-print"`（或把 class 加進 `print.css` 的隱藏清單）：`styles.test.ts` 會檢查，漏了測試會失敗。只在螢幕上有用的「↑ 回到章首」按鈕加 `no-print`（`printPrep` 另外用文字比對補標 `data-no-print`，是保險不是規範）。圖是接近可視範圍才畫的，所以 Ctrl／⌘+P 會先送一次 `beforeprint` 讓所有圖開始畫，等到沒有「載入中」的佔位框（最多 `PRINT_WAIT_MS`）才開列印對話框；從瀏覽器選單列印不等，沒畫好的圖印出補救說明。窄欄裡不換行的膠囊（`.ver-chip`、`.models-status`）在 `@media print` 改成可換行，直式紙張才放得下寬表格。
- **站內搜尋**（`src/components/search/`；`Layout` 的頂列放 `<SearchButton>`）：快捷鍵 `/`（正在輸入框、文字區、下拉選單裡時不攔；`/formulas` 自己有 `/` 快捷鍵，列在 `ROUTES_WITH_OWN_SLASH`，也不攔）與 ⌘K／Ctrl+K（面板開著再按一次就關）。面板以 `React.lazy(loadSearchPalette)` 延後載入，索引**沒有建置步驟**，第一次開面板時才由 `buildIndex.ts` 從站上既有的登錄彙整（所以 `search/` 不可 import plotly／mermaid 或任何章節的 `index.tsx`，只能有資料）。
  - `searchCore.ts`（純函式）：`SearchEntry`（`kind`、`id`、`title`、`tex?`、`detail?`、`to`、`haystack`、`el?`、`revealSelector?`）、`makeEntry`、`scoreEntry`（id 完全相同 100、id 開頭 80、id 包含 60、標題開頭 50、標題包含 40、其他 10；多個 token 相加且全部都要符合）、`search(entries, query, perGroup = 8)`（依 公式／章節／實驗 preset／勘誤／術語／手算題 分組；空查詢只列目前這一頁的段落）、`collectPageSections(routePath, root)`（開面板時從 DOM 讀目前這一頁的 h2：有 id 的目標是 `路徑?a=id`，沒有 id 的直接捲到 `el`）。字串正規化沿用公式速查頁的 `normalizeSearch`，所以 `σ_w`、`\sigma_w`、`sigma w` 找得到同一條公式。
  - `buildIndex.ts` 的來源與目標格式：公式 `ALL_FORMULAS` → 該章 `?f=<ID>`（章不在 registry 時 `/formulas?f=`）；章節 `PAGES`＋Dashboard 的 `CHAPTER_META` 一句話摘要與附錄 E 的 15 個問題 → 頁面路徑；preset `ALL_PRESETS` → `presetHref` ＋ `?a=exp-<experiment>`；勘誤 `src/data/errata.json` → `/verification?e=<eid>`；術語 `GLOSSARY` → `/formulas?q=<中文名>`（到了之後由 `revealSelector` 捲到那一列）；手算題 `ALL_HANDCALCS` → 該頁 `?a=handcalc-<ID>`。新增一種可搜尋的內容就在 `buildIndex.ts` 加一個 `…Entries()` 並在 `searchCore.ts` 的 `SearchKind`、`KIND_ORDER`、`KIND_LABEL` 登記。
  - 目標在本頁就直接捲過去（同 `<AnchorLink>`），否則 `navigate(to)`；≤ 600 px 面板是全螢幕的 sheet；≤ 900 px 頂列的搜尋鈕只剩圖示，≤ 359 px 品牌字只留「LMS」。

## 整站改善第三批：KaTeX 輸出模式、worker pool、建置衛生（perf-more）

- **KaTeX 輸出模式**（`src/components/Tex.tsx` 的 `renderTex`）：獨立公式（`<TexBlock>`、`renderTex(src, true)`）維持 `htmlAndMathml`；行內（`<Tex>`、`<MathText>`／`mathText` 轉出來的公式、`renderTex(src, false)`）改成只出 `html`。整本書有上千個行內公式，每個附一份 MathML 會讓 DOM 多出約 18–22%（`/ch/05` 元素數 90,144 → 73,500、`/formulas` 106,833 → 88,566）。
  - 無障礙：行內 `<Tex>` 的外層 `<span class="c-tex">` 帶 `role="math"` 與 `aria-label`（`texToSpeech(src)`，和 `accessibleText` 同一套規則；不含 `$`、`\`、`{}`、`^`、`_`）；KaTeX 的 `.katex-html` 本來就是 `aria-hidden`。獨立公式仍靠 MathML。`speech.ts` 只吃 TeX 原始碼，不依賴 MathML。
  - TeX 原始碼的載體：行內公式在 `.katex` 底下多一個 `<span class="katex-mathml" hidden><annotation encoding="application/x-tex">…</annotation></span>`（2 個元素；`hidden` → `display:none`，不被朗讀、不被複製、不佔版面）。各章測試用 `k.querySelector('annotation')`、`.katex-mathml annotation` 還原公式原始碼，所以不要拿掉這個載體。**不要**在測試裡找行內公式的 `<math>`（只有 `.katex-display` 裡才有）。
- **Worker pool**（`src/workers/pool.ts`，從 `@/workers` 匯出 `WorkerPool`、`getSharedWorkerPool`、`resetSharedWorkerPool`、`warmUpWorkerPool`）：
  - 所有沒注入 `createWorker` 的 `SimWorkerClient`（也就是每個 `useWorkerTask`）共用一個全站 pool：最多 2 條 worker（`DEFAULT_MAX_WORKERS`）、每條閒置 60 s（`DEFAULT_IDLE_MS`）後終止、下次需要再建；第 3 個以上的工作排隊（先進先出）。同一個模組的工作優先回到已載入該模組的閒置 worker。
  - 取消：佇列中的工作直接移除；執行中的工作終止它自己的 worker（真正停止計算），**不影響共用 pool 的其他實驗**，下一個工作會補一條新 worker。worker 崩潰只讓正在跑的那個工作失敗。
  - 環境沒有 Worker（jsdom／node）或建立失敗 → inline（和以前相同）。`useWorkerTask` 的對外 API 不變（新增可選的 `pool` 選項，測試用）。測試注入 `createWorker` 時 client 用自己私有的 pool；要在測試之間重置共用 pool 用 `resetSharedWorkerPool()`。
  - 取捨：上限 2 表示 3 個以上的重工作（例如 /lab 同時跑 pipeline、preview、訓練）會排隊，總時間可能比各開一條 worker 長；計算本身才是大頭（`runPipeline` 約 1.7–1.9 s），冷啟動只有約 7–20 ms。要調整上限改 `DEFAULT_MAX_WORKERS`。`warmUpWorkerPool()` 可在已知馬上要跑實驗的頁面先把一條 worker 暖好（目前沒有頁面呼叫）。
- **useWorkerTask 與 StrictMode**：卸載的 cleanup 改成 microtask 後才 dispose，並以 `generation` ref 比對：StrictMode 的「模擬卸載→立刻重新掛載」是同步的，所以 client 與第一次 effect 裡呼叫的 `run()` 都保留；真的卸載才取消。第一次 run 不再被取消（但呼叫端的 effect 仍會再 run 一次，這是 StrictMode 的預期行為）。
- **建置**：`vite.config.ts` 的 `chunkFileName` 把路由 chunk 命名成 `chapter-chNN-<hash>.js`、`page-<名稱>-<hash>.js`（原本是上百個 `index-<hash>.js`）；`chunkSizeWarningLimit` 從 6000 降到 1500 kB（Plotly 約 1,385 kB 剛好不警告，其他 chunk 超過就會在 `vite build` 看到警告）。`scripts/check-bundle-size.mjs` 另外和 `scripts/bundle-baseline.json` 比較：plotly／最大非 plotly chunk／總和，或任何 chunk 家族（檔名去掉 hash）成長超過 10%（家族另需多 20,000 B）就印警告（GitHub Actions 內是 `::warning::`，不影響結束碼）；刻意變大後用 `--update-baseline` 重產基準檔。

## ARIA 模式、表格標題、觸控目標、404 與頁面標題（a11y-aria）

- **Tabs**（`src/components/useRovingTabs.ts`；`CodeCompare`、`HandCalc` 的手算模式已使用）：`const tabs = useRovingTabs(count, active, setActive)`，`<div role="tablist" onKeyDown={tabs.onKeyDown}>`、每個 `role="tab"` 展開 `{...tabs.tabProps(i)}`（`id`、`aria-selected`、`aria-controls`、roving `tabIndex`：只有選中的分頁是 Tab 停靠點）、每個 `role="tabpanel"` 展開 `{...tabs.panelProps(i)}`（`id`、`aria-labelledby`）。← → 循環移動並選取（焦點跟著走），Home／End 跳頭尾；垂直 tablist 傳 `{ orientation: 'vertical' }`。尚未改用的 tab 類元件（`CaseSelector`、`Derivation` 的分頁、`pages/lab/index.tsx`）照同樣寫法換成這個 hook 即可。
- **Quiz**：`role="radiogroup"` 以題目（`aria-labelledby`）命名，選項仍是原生 `<input type="radio">`（同一個 `name`：Tab 只停一個、方向鍵切換並選取）。**Callout**：有標題時 `role="note"`（`kind="danger"` 是 `role="alert"`）並以 `aria-labelledby` 指到標題；`title={null}` 就沒有名稱。
- **表格**：共用表格元件一律有 `<caption>` 與 `<th scope>`——`MetricTable`（沒給 `caption` 時是視覺隱藏的「指標表」）、`SymbolTable`（視覺隱藏的「符號表：<標題>」，第一欄是 `<th scope="row">`）、formulas 頁的 `<TableWrap caption="…">`（children 是單一 `<table>` 時在最前面插入視覺隱藏的 `<caption class="c-sr-only">`）。名稱欄位不放 `$…$`（要先過 `accessibleText`）。
  - **安全網**（`src/app/a11yEnhance.ts`，Layout 在 `<main>` 上以 `watchA11y` 監看 DOM，至多每 200 ms 掃一次）：各章手寫的 `<table>` 沒有 `<caption>` 時，插入視覺隱藏、帶 `data-auto-caption` 的 `<caption>`，內容是「表格：<最近的上一個標題>」（在 `<figure>` 裡用 `<figcaption>`；同標題底下有多張加「（第 n 張）」；KaTeX 標題以 `texToSpeech` 轉成可念文字）；沒有 `scope` 的 `<th>` 補 `col`（`<thead>` 內或整列都是 `<th>`）或 `row`（`<tbody>` 內、同列還有 `<td>` 的第一格）。作者自己寫的 `<caption>`、`role="presentation"` 的表格、已有的 `scope` 一律不動；重複執行不再有變動。有明確標題的表格請自己寫 `<caption>`（可視覺隱藏：`className="c-sr-only"`），不要靠自動標題。
- **徽章與 tooltip**（`Tags.tsx` 的 `TipBadge`；`ClaimTag`／`ModelLevel`／`SourceTag`／`TestBadge` 共用）：徽章只是標示，**沒有 `tabIndex`、不可聚焦**（一章有幾十個，不佔 Tab 停靠點）。滑鼠移上去顯示；觸控／點擊切換 `is-open`（點徽章以外的地方收起）；Esc 關閉（`is-dismissed`，WCAG 1.4.13）；tooltip 以 `aria-describedby` 連到徽章，顯示前是 `display:none`。新增有 tooltip 的元件照這個模式，不要再用 `tabIndex={-1}` 讓它「可點擊聚焦」。
- **觸控目標與輸入框字級**（`global.css` 檔尾，≤ 600 px；桌機不變）：`button`／`summary`／`[role=tab]` 最小 24×24，`.btn`／`.c-code-tab`／`select`／文字輸入框最小 32 px 高；內文連結可點範圍上下各加 4 px（`padding-block` 抵銷 `margin-block`，不影響排版）；`select`／`textarea`／文字輸入框一律 `font-size: 16px !important`（iOS 聚焦 < 16 px 會放大整頁；`!important` 是為了贏過各元件自己的 class 規則）；`input[type=range]` 44 px 高、thumb 28 px；`.c-quiz` 的單選鈕 24 px。各頁自己的 class 若把按鈕做得比 24 px 小，在那一頁的 CSS 補 `min-height`，並用 `dom-eval.mjs`（`mobile` 參數）量「寬或高 < 24 的 button／a／select／input」確認為 0。
- **404 與頁面標題**：`src/app/NotFound.tsx`（App 的 `path="*"`）說明找不到的網址，並給三個出路——回 Dashboard、打開全站搜尋（`useNavigationInfo().openSearch`，Layout 提供，和頂列 🔍 鈕、`/` 鍵同一個入口）、依群組分段的章節清單。`document.title` 一律是 `<registry 的 title> · LMS × PLL Calibration Lab`（`documentTitleFor`；Dashboard 用「Dashboard / 學習路線」，404 是「找不到頁面」），由 `src/app/navigation.tsx` 的 `<DocumentTitle entry>` 設定；App 把它放在 `<PageFrame>` **後面**（同一個 commit 裡後面的 effect 後執行，才不會被 PageFrame 內部的標題蓋掉）。
- **上一頁／下一頁**：`pageNeighbours(id)`（`src/app/navigation.tsx`）——章節鏈（Dashboard → Part A → B → C → D，registry 順序）與工具頁（`group === 'tools'`）是兩條獨立的鏈，不互相接：Part D 最後一頁沒有下一頁、第一個工具頁沒有上一頁。取代 `registry.ts` 的 `neighbours`（它把所有頁面串成一條，Verification → Lab 的跨組跳轉沒有意義）。
- **ModeGate 佔位**（`src/app/settings.tsx`）：Beginner 模式下被藏起來的區塊顯示一行「（這一段在 Engineer 模式才展開：<summary>）」加「切換到 Engineer」按鈕（`setMode(min)`，並播報）；`<ModeGate min="engineer" summary="單位換算的細節">`，`summary`（可選，可含 `$…$`）沒給就是通用句「（這一段在 Engineer 模式才展開）」。Engineer 看 `min="research"` 的區塊維持原樣（不渲染、不佔位）。測試若在 Beginner 模式數按鈕或段落，要把佔位算進去，或先 `localStorage.setItem('lmspll.mode', 'engineer')`。

## 2026-10-19 新增（整站改善第三批，correctness-signoff）

- **`src/simulation/models/stability.ts`：以極點的模態展開數 k₉₅**（§8.3 補充；附加在檔案末尾）
  - `delayModes(g, d): DelayModal` — 求 `z^{d+1} − z^d + g = 0` 的根（`polyRoots`），依相對容差 `1e-6` 分群成重根（這個多項式最多二重，在 `z = d/(d+1)`），再用 `d + 1` 個初始條件 `y_{−d} = … = y_0 = 1` 解出模態係數：實根群 `m` 重 → `c_0…c_{m−1}`（`y_k ∋ c_p k^p λ^k`），共軛對群 → `2m` 個實未知數（`y_k ∋ 2 Re(c_p k^p λ^k)`）。`modes: null` 表示解不出來（例如 deadbeat `λ = 0`）。
  - `delayModalValue(modal, k)`、`delayModalBound(modal, k)` — `y_k` 與三角不等式上界 `Σ|c_p| k^p ρ_i^k`。
  - `settleFromPoles(g, d, frac = 0.05, maxSteps = SETTLE_FROM_POLES_MAX_STEPS): PoleSettle` — `blocks = 1 + max{k : |y_k| > frac}`；掃到「上界進入單調遞減區且 ≤ frac」就停（`provenAt`），這是證明不是量到的門檻。`asymptotic = max(1, ⌈ln frac / ln ρ⌉)` 另列；`exact = false` 表示證明需要的步數超過 `maxSteps`（主極點的 `ln(frac/A)/ln ρ` 已超過時直接回報，不掃）；`method: 'modes' | 'recursion'`（後者只在 `modes: null` 時退回逐 block 遞推）。不穩定（含 `g ≤ 0`）回傳 `∞`。
  - 與 `src/pages/dashboard/thesisModel.ts` 的 `settleDelayed` 在 `d = 0…6` 的整個穩定區逐點相同（`stability.test.ts`）；Sign-off 的 `cornerJudge`（`src/pages/signoff/judges.ts`）與手算題 HC-SO.4 改用它，`CornerRowResult` 多了 `settleMethod`。
- **交叉比對欄的語意**：`CheckStatus` 四種值的定義搬到 `src/components/types.ts` 的註解與 `docs/dev-conventions.md` §9；`CheckEntry.note` 是必附的一句說明（`ExperimentShell` 早就會顯示它，不需要改元件）。
- **`/lab` 的定點 vs 浮點成對比較**（`src/pages/lab/`）：`store.tsx` 的 Monte Carlo 與 FCW sweep 引擎在 `quantize` 時，每一段算完後再用 `{ ...base, quantize: false }` 跑一次同 seeds／同 FCW 的浮點對照（`McState.twinChunks`、`SweepState.twinPoints`，與 `chunks`／`points` 一一對應）；`logic.ts` 的 `mcFixedPointCheck(chunks, twinChunks, lsbFs)`（每個 seed 一對，Student-t CI，判定 `|mean d| ≤ 1 LSB + 4 SE`）與 `sweepFixedPointCheck(points, twin, opts, lsbFs)`（逐點，SE 用 `ar1MeanVar`）；`mcCrossCheck(checks, quantize, fixedPoint?)`、`sweepCrossCheck(points, opts, quantize, twin?)` 的簽名多了對照參數。
- **Ch02 `BatchVsSgd.tsx`**：`batchVsSgdMcCheck(p, seed, runs = BATCH_MC_RUNS)`（12 個 seeds 的 `w_SGD − w_LS`，判定 `|mean| ≤ 4·se`；transient 未消失或發散時 `n/a`），數值在 `ch02.test.tsx` 逐 seed 與 `batchVsSgd` 核對。

## 2026-10-19 新增：章首／章末骨架（PageFrame + chapterMeta）

- **資料**：`src/app/chapterMeta.ts` — `CHAPTER_FRAME_META: Record<pageId, ChapterFrameMeta>`、`chapterFrameMeta(pageId)`、`chapterChain()`（從 ch00 沿 next 走出的順序）、`READING_RATE`、`estimateReadingMinutes(counts)`；型別 `ChapterFrameMeta { reading, readingMinutes, errata, prereqs: ChapterPrereq[], next: ChapterNext }`、`ChapterPrereq { label; ch?; sec?; anchor? }`、`ChapterNext { page; hook }`。欄位與測試規則見 `docs/dev-conventions.md` §1.4；版面規則見 `docs/teaching-style.md` §9。
- **`ChapterInfoStrip({ entry, meta, handcalcIds?, hasSymbols? })`**（`src/components/ChapterInfoStrip.tsx`）：`nav.c-chinfo[aria-label="本章資訊"]`，項目依序 `規格書 §`（`entry.specSections`）、`驗證`（每個 T-id 一個 `TestBadge`）、`閱讀時間`（三種模式，目前模式 `.is-current` 並標 `aria-current`）、`勘誤 N 項`（`NavLink` 到 `/verification?e=<第一條>`，`title` 列出全部）、`手算 N 題`（`AnchorLink` 到 `handcalcIds[0]`；陣列是 PageFrame 從 `.c-handcalc[id]` 掃出來的 DOM 順序，空陣列就不列）、`符號表 ↓`（`AnchorLink id="symbols"`；`hasSymbols` 為 false 就不列）。每個 `li.c-chinfo-item` 有 `data-item="spec|tests|reading|errata|handcalcs|symbols"`。用到 `useSettings()`，要在 `SettingsProvider` 與 `<Router>` 裡（Router 之外退回 `<a href="#/…">`）。
- **`PrereqCheck({ items, title? })`**（`src/components/PrereqCheck.tsx`）：`aside.c-prereq-check[aria-label]`，`ul` 每條一個 `li`；`label` 經 `mathText`；有 `ch` 時後面接 `→` 與一個連結——有 `anchor` 是 `NavLink.c-chref` 到 `${該章路徑}?a=${anchor}`（`data-chref`、`data-anchor`；載入後由 `AnchorDeepLink` 捲過去），沒有就是 `<ChRef ch sec>`。不是 `<details>`：三種模式都展開。`items` 為空不畫。
- **`ChapterHandoff({ next })`**（`src/components/ChapterHandoff.tsx`）：`aside.c-handoff[data-next=pageId]`，kicker「下一章要解決什麼」（下一頁不是章節時是「接下來要做什麼」）＋ 一段「`<ChRef>側欄名稱</ChRef>`：hook」；`chapterCodeOf(pageId)` 把 `'ch05'`→`'05'`、`'ch11b'`→`'11b'`、`'case-sspll'`→`'07b'`、其他→`null`（用一般的 `NavLink.c-chref`）。
- **PageFrame 的插槽**（`src/app/PageFrame.tsx`）：`placeChapterSlots(root)` 找 root 裡第一張 `figure.c-mermaid`（緊接著的 `.c-map-note` 也算在圖裡）與 `#symbols`，分別在其後／其前放 `div[data-chapter-slot="opening"].c-chapter-opening` 與 `div[data-chapter-slot="handoff"]`（已存在就重用、在別處就搬回來），並回傳 `{ opening, handoff, handcalcIds, hasSymbols }`；PageFrame 在 `useLayoutEffect` 裡掃第一次、之後用 `MutationObserver`（`CHAPTER_FRAME_RESCAN_MS` = 150 ms 合併）重掃，再用 `createPortal` 把「strip → 模式提示 → PrereqCheck」畫進章首插槽、`ChapterHandoff` 畫進章末插槽；沒有圖／沒有 `#symbols` 時退回內容前面／後面。只有 `chapterFrameMeta(entry.id)` 有資料的頁面才有這些；h1 上方的 `.page-kicker`（規格書／驗證 eyebrow）已移除。樣式在 `src/components/chapterFrame.css`（由 PageFrame import；token 來自 global.css，沒有固定高度與 `overflow: auto`）。
- **各章的配合**：章節 root 的第一個子元素是問題區塊、第二個是 `SystemMap`、圖後的說明段落加 `c-map-note`；刪掉自己的「本章符號表在最後 ↓」、清單式勘誤索引與手算索引（Ch01／Ch02 解釋勘誤內容的說明框保留）；Intro 元件若要讓標籤列排在地圖之後，加一個 `afterMap?: ReactNode` prop（Ch01、Ch09、Ch11、Ch12、Ch13、Ch14 已這樣做）。

## 2026-10-19 新增：DTC INL 校正模型與 Ch11b（depth-dtc-inl）

- **`src/simulation/models/dtcInl.ts`**（純函式、無 React／DOM；worker 可呼叫 `foldingAnalysis`、`simulateInlLms`、`basisComparison`、`analyzeInlStructure`，各收一個 structured-cloneable 參數）。正規化 code `x ∈ [−1, 1]`（`generateInlCode({ kind: 'uniform' | 'first_order' | 'mash111', frac?, bits?, seed?, length })`：MASH 餘數 `r/2`、first-order `2(r + ½)`），INL `inlValue(x, { d2, d3, sawAmp, sawSegments })`，誤差 `e = (a − w)x + b + d(x) − c(x) + v`（docs/assumptions.md §2a 第 7 點）。
  - 噪聲折返：`MASH_CODE_AUTOCORR = (1/48)[6, −4, 1]`、`MASH_CODE_FIR = [−½, 1, −½]`、`UNIFORM_KAPPA4 = −1/120`；`foldedPsdDc(R, 2 | 3)` = `p!·Σ_m R[m]^p`（Gaussian–Isserlis，雙邊 DTFT 在 DC 的值）、`foldedPsdDcLinearProcess(R, h, κ4)` = `2ΣR² + κ4(Σh²)²`（線性過程精確式）、`iidSquaredPsdDc(E[x⁴], σ²)`、`linearProcessSquaredVariance`、`inbandPower(S0, νB) = S0·2νB`、`foldingPrediction(R, { d2, d3 }, νB)`、`autocovariance(x, maxLag)`；`foldingAnalysis(p)` 回傳 Welch PSD（已去 DC、抽樣到 ≤ 1024 點）、帶內功率的量測／自相關加總／精確式／Gaussian 四種值、峰度與警告。
  - 校正結構：`StructureConfig { structure: 'piecewise' | 'lut' | 'poly', K, J, M, basis: 'monomial' | 'legendre' | 'legendre_norm' | 'chebyshev', gainMode: 'fixed' | 'adapt' }`；`regressorInto` / `regressor`、`correction`、`momentMatrix(x, cfg)`（樣本 `R`）、`uniformMomentMatrix(cfg)`（uniform 的封閉式：分段 `diag((x_{k+1}³ − x_k³)/6)`、LUT `diag(1/J)`、monomial Hankel、Legendre diag、Chebyshev 以 Simpson 積分）、`hankelFromMoments`、`eig2`、`visitProbabilities`、`lsOptimum`（`R` 奇異時最小範數解）、`uniformProjection`。
  - 收斂與變異：`modeAnalysis(R, Kq, μ, N, precond, γ, etaScale)` → `{ lambdas, cond, poles, k95, k95Slowest, tauSlowest, modeVar, paramStd, stable, singular, warnings }`（MSE-LMS 傳 `Kq = 1`、`etaScale = σ_v² + floor²`；`λ = 0` 的模式 pole 恰為 1，不算發散）；`meanFieldResidual(R, δ0, Kq, μ, blocks, floor, M?)`；封閉式 `segmentClosedForm(k, K, μ, σ_v, N)`、`lutClosedForm(J, μ, σ_v, N)`（含 `samplesPerBinPerTau = N/(μK_q)`、`effectiveSamples = 2N/(μK_q)`）、`lutApproxRms({ d2, d3 }, J)`、`uniformResidualAfterGain`、`hardwareCost(cfg)`。
  - 模擬：`simulateInlLms(p)`（block Sign／MSE LMS；`precond !== 'none'` 時 `ϑ ← ϑ + M G`，`μ` 不用）回傳軌跡（≤ 400 點）、殘餘 INL rms 曲線、mean-field 曲線與 `k95Analytic`、`residualRmsPredicted = √(floor² + Σλ_iVar(ξ_i))`、量測的 `k95Measured`（殘餘超出量相對終值降到 5%）、LS 最佳解與警告（gauge、空格、飽和、未收斂）；`basisComparison(p)` 對多種基底各跑 mean-field 與 MC。code 序列最長 `2^20`（`MAX_CODE_SAMPLES`），`R` 與 LS 用前 `2^16` 個樣本（`MOMENT_SAMPLES`）。
  - `#region core:*`：`inlShape`、`foldedPsdDc`、`foldedPsdDcExact`、`hermiteResidual`、`regressor`、`modeAnalysis`、`lutApproxRms`、`meanFieldResidual`、`inlBlockLms`。
- **Ch11b**（`src/chapters/ch11b/`，路由 `/ch/11b`，registry id `ch11b`，group C，`specSections: ['11']`，沒有 T-id）：結構同 Ch11（`index.tsx` + `sections/` + `experiments/` + `formulas.ts`（F-11B.1–14）+ `handcalcs.ts`（HC-11B.1–5）+ `diagrams.ts`（6 張）+ `Fig.tsx`／`Hand.tsx`／`common.tsx`／`chapter.css`，class 前綴 `ch11b-`）。實驗 id：`dtc-inl-folding`、`dtc-inl-lms`、`dtc-inl-basis`；presets `src/data/presets/dtc-inl-*.json`（10 個）。公式 ID 的章節部分用大寫（`F-11B.n`、`HC-11B.n`）：`/formulas` 頁的 ID 規則是 `^F-[A-Z0-9]+\.\d+$`。
- **Golden**：`golden/lms_pll_golden/dtc_inl.py`、`golden/test_dtc_inl.py`（`test_S11b_*`，無 T-id）、vectors `dtc_inl_folding.json`、`dtc_inl_segments.json`、`dtc_inl_basis.json`（`export_vectors.py` 的 Ch11b 區塊）；TS 端 `src/simulation/models/dtcInl.test.ts` 比對（封閉式 rel 1e-12、特徵值／條件數 rel 1e-9 + abs 1e-12、`θ*` abs 1e-9、整數 `k95` 完全相同）。

## 2026-10-19 新增：整合收尾（wave 3）

- **`scripts/reading-time.mjs`**：量每章在三種學習模式下的內容量並估算閱讀時間（`--base`、`--routes`、`--modes`、`--out`、`--chrome`；係數直接讀 `src/app/chapterMeta.ts` 的 `READING_RATE`）。印出的 `reading: {…}` 可直接貼回 `CHAPTER_FRAME_META`。公式係數是每條獨立公式 0.2 分（0.5 分會把手算題與推導的每一步都算成一段閱讀，一章變成 7 小時）；`reading` 存的是原始內容量，改係數不必重量。
- **`useRovingTabs`** 由 `@/components` 匯出；`CaseSelector` 也用它（Case 沒有對應的 tabpanel，只用 roving tabindex 與 ← → Home End，不用 `tabProps` 的 `aria-controls`）。
- **`pageNeighbours`**（`src/app/navigation.tsx`）取代 `registry.ts` 的 `neighbours`：章節鏈與工具頁鏈各自獨立，`PageFrame` 的上一頁／下一頁用它；瀏覽器分頁標題只由 `<DocumentTitle>`（App.tsx）設定。
- **Ch04 的 Part 拆分**（`src/chapters/ch04/common.tsx`，章內元件，尚未提升到共用層）：`PartHead({ n, title, id, children })`（Part 1 的標題橫幅）、`PartFold({ n, title, id, lead, children })`（Part 2 的 `<details>` 外框，key 綁定學習模式；Beginner 收合、Engineer／Research 展開，內容永遠在 DOM 裡）、`jumpTo(id)`（用共用的 `scrollToElement`，會展開祖先 `<details>`）。規範見 `docs/dev-conventions.md` §1.5。
- **章首骨架套用到 Ch04、Ch11b**：問題區塊是 root 的第一個子元素、系統地圖第二個、「你在這裡」加 `c-map-note`；Ch04 的符號說明、接法與目錄收在 `.ch04-guide`（排在 PageFrame 的 strip 與先備自檢之後）。各章已刪除不再使用的章首連結元件（`SymbolsLink`／`SymbolsJump`／`scrollToSymbols`）與對應的 CSS。

## 2026-10-19 新增：分享與回連（wave 4，share-links）

目標：preset／seed 進網址、複製連結、勘誤徽章連到該條、閱讀位置記憶、思考題進度。以下元件與函式都已完成並有測試；**接進 `ExperimentShell`、Dashboard、各章的 `Erratum` 還沒做**（那些檔案由別的人負責），接法寫在每一項最後。

- **`src/components/experimentUrl.ts`**（純函式 + hook；測試 `experimentUrl.test.ts` 用一個假的 shell）
  - 網址格式：`#/ch/01?a=exp-<experimentId>&p=<presetId>&seed=<n>`。`a` 是實驗外框的 DOM id（`ExperimentShell` 的 `<section id="exp-<id>">`），所以它同時是全站的「頁內錨點」參數：打開連結時 `AnchorDeepLink` 會把頁面捲到這個實驗；讀的時候 `a=<experimentId>`（沒有 `exp-`）也接受。`p` 是 `presetKey(preset)`（`preset.id`，沒有就用名稱的 slug）；`seed` 是 0–4294967295 的整數，**只在使用者改過 seed（或網址原本就有）時才寫**，沒碰 seed 的人複製出來的連結不會把種子寫死。
  - 一律 `history.replaceState`（不新增歷史、不觸發路由；react-router 的 `useLocation().search` 看不到這次寫入，所以不會重畫或再捲一次）。寫入時 `a` 換成這個實驗、拿掉 `f`（`a` 與 `f` 互斥）與舊式 `preset`、保留其他參數；同一頁有好幾個實驗時，網址只屬於最後一個動過的。
  - 相容 ch01 既有的 `?preset=<id>`（Gallery、搜尋結果的連結，`useUrlPreset` 讀它）：`p` 不存在時當作 `p` 讀（不看 `a`，呼叫端要用 `findPresetByKey` 確認它屬於這個實驗）；一旦寫入新參數就把 `preset=` 拿掉，免得重新整理時兩個來源打架。
  - API：`experimentAnchorId(id)`、`presetKey(p)`、`findPresetByKey(presets, key)`、`parseExperimentUrl(route, id)`、`experimentRoute(route, id, state)`、`readExperimentUrl(id)`、`writeExperimentUrl(id, state)`、`experimentShareUrl(id, state, loc?)`（絕對網址，用參數重算，不依賴 window 上已寫的內容）、`useExperimentUrl(id, { presetId, seed })`（改變時寫入；回傳掛載時網址原本的 `initial`）、**`useExperimentUrlSync({ experimentId, seed, onSeedChange, presets, onLoadPreset })`**（ExperimentShell 要呼叫的那一個：掛載時套用網址上的 preset 再套用 seed；回傳 `{ presetId, seed, loadPreset }`）。
  - **ExperimentShell 的接法**（三處）：(1) 函式本體開頭 `const url = useExperimentUrlSync({ experimentId: id, seed, onSeedChange, presets, onLoadPreset })`——掛載時網址的 `p`／`seed` 在這裡套用；(2) 工具列 preset `<select>` 的 `onChange` 把 `onLoadPreset(p)` 換成 `url.loadPreset(p)`（先記下 presetId 才寫網址）；(3) `seed` 改變不用另外接——hook 用 `seed` 的值自己偵測（`SeedControl` 的 `onSeedChange`、preset 自帶的 seed、網址的 seed 都走同一條路）。`ExperimentPreset`（`types.ts`）要加一個選填的 `id?: string`，ch01 的 `toPresetList` 帶上 `id: p.id`（`PresetEntry.id`），否則 key 是名稱的 slug（穩定，但改名字網址就失效）。
- **`src/components/CopyLinkButton.tsx`**：`<CopyLinkButton experimentId presetId? seed? label? />`。按下去才計算網址（永遠是最新的 preset 與 seed），`navigator.clipboard.writeText`；成功 → `role="status" aria-live="polite"` 區顯示「已複製」（2.5 秒後消失）；沒有 clipboard API 或被拒絕 → 不假裝成功，顯示一個已全選、唯讀的文字框（`aria-label="分享連結"`）。樣式 `copyLink.css`（只用 `.btn` 與 token）。**接法**：ExperimentShell 工具列（`.c-exp-toolbar`，seed 與 preset 之後）放 `<CopyLinkButton experimentId={id} presetId={url.presetId} seed={seed} />`；沒有 `seed`／`presets` 的實驗也放（連結只有 `a=`，仍可定位到實驗）。
- **`src/components/links/ErratumLink.tsx`**（`@/components/links` 匯出 `ErratumLink`、`erratumRoute`）：`<ErratumLink id="E44" />` 畫「勘誤 E44」徽章（嚴重度決定顏色，`title` 是「E44（嚴重）：§11 Bias / INL」，取自 `src/data/errata.json`），連到 `/verification?e=E44`。在 Router 裡是 react-router 的 `<Link>`（站內導覽），之外退回 `<a href="#/verification?e=E44">`；編號不存在時照樣連結，但標 `data-missing="true"`、提示「找不到此勘誤」。驗證頁本來就支援 `?e=`（`pages/verification/index.tsx` 的 `parseDeepLink` + `waitAndReveal`，卡片 DOM id 就是 `E44`；實測 `/verification?e=E44` 捲到那張卡片、頂端在 topbar 下 68 px、焦點在卡片上）。**接法**：各章自己的 `Erratum`／`ErratumNote`／`ErratumRef`（ch00、ch01、ch03–ch14 的 `common.tsx`／`shared.tsx`，`pages/papers`、`pages/roadmap`、`pages/signoff`，共 10 份以上）可以逐步改成包一層 `ErratumLink`；章內的 `children` 說明文字用 `<ErratumLink id>說明</ErratumLink>` 的 children。ch01 目前連到 `#/verification`（沒有 `?e=`），ch09 的帶 `?e=` 但是自己的樣式。
- **`src/app/scrollMemory.ts`**（`useScrollMemory()`，`Layout` 呼叫一次）：每個路由路徑記最後的 `scrollY` 到 `sessionStorage['lmspll.scroll.<path>']`（每個 `scroll` 事件同步寫；離開時才寫會記到新頁面造成的位移）。**還原條件**：這次導覽是整頁載入（重新整理）或 `POP`（上一頁／下一頁），且網址沒有 `?a=`、`?f=`、`?e=`，且記過 ≥ 40 px；點連結換章（`PUSH`）從頂端。還原方式同 `settleScroll`：每 80 ms 檢查，頁面夠高才（瞬間）捲過去，之後 2 秒內偏掉會拉回來，使用者自己動了（wheel／touch／key／mouse）就停；還原期間不寫入（`PageFrame` 換頁時的 `scrollTo(0, 0)` 不會覆蓋記住的位置）。同時把 `history.scrollRestoration` 設成 `manual`（瀏覽器內建還原發生在 lazy 內容長出來之前，會被夾到頁尾）。實測（`/ch/01`）：捲到 3262 → 重新整理 → 3262；側欄點第 2 章 → 0；上一頁 → 回到離開時的位置；`?a=symbols` 的網址捲到 `#symbols`，不還原。
- **`src/app/quizProgress.ts`**（`Quiz` 已接好）：作答時寫 `localStorage['lmspll.quiz.<pageId>.<quizId>'] = { picked, correct, at }`；`Quiz` 掛載時登記自己，該頁的題目清單另存 `lmspll.quizset.<pageId>`（讓別頁讀得到分母）。`pageId` 是 registry 的頁面 id（`'ch04'`、`'case-sspll'`，由網址決定）；`quizId` 是 `Quiz` 的新 prop `id`，沒給就由「標題 + 題目文字」雜湊（`makeQuizId`；題目文字不變 id 就不變，切學習模式、調整順序都不影響舊紀錄）。選擇題選了選項就記（`correct` 為 true／false，改選會覆蓋）；計算題（沒有選項）第一次打開解析就記（`picked`／`correct` 為 null）；只看解析不選的選擇題不算。**不還原**上次選的選項（避免整頁測試與重新作答被舊狀態干擾）。
  - **Dashboard 的讀法**：`quizStats(pageId) → { answered, correct, total }`（`total` = 頁面開著時是目前掛著的題數，否則是上次掛載時記下的題數，從沒開過是 0；`answered` 只算清單內的題；`correct` 不含計算題），或 React 版 `useQuizStats(pageId)`（作答、其他分頁的 `storage` 事件都會更新）。章節卡片可顯示「思考題 3/5」；`total === 0` 時顯示「尚未開啟」而不是 0/0。也可以把 `answered === total && total > 0` 當成「已讀」的建議條件之一（現在「已讀」是 `lmspll.dashboard.done` 手動勾選）。其他：`recordQuiz`、`readQuiz`、`clearQuizProgress(pageId?)`、`subscribeQuizProgress(fn)`、`registerQuiz`、`pageIdForPath`、`currentPageId`。
  - 測試：在 `localStorage`／`sessionStorage` 有東西的 jsdom 裡數東西或點選項時，注意這兩個 storage 會跨測試保留（`beforeEach` 清掉）。

## 圖的文字替代（wave 4，figure-alt）

方塊圖、系統地圖、Plotly 圖原本只有圖說；現在每張圖下方都有一個**預設收合**的 `<details>`，螢幕閱讀器用 `<figure aria-describedby>` 指到它。內容是惰性的：`FigureDetails` 只在使用者展開後才呼叫 children 函式，收合時每張圖只多 `<details><summary>` 兩個元素（`/ch/05` 工程師模式實測 100,076 個元素裡多 80 個，0.08%；Mermaid 接上 `chart` 後再多 52 個，合計約 0.13%）。樣式在 `src/components/figureAlt.css`（沒有固定高度，不出現小捲軸）。

- **`diagramText.ts`（純函式，無 DOM）**：`parseDiagramText(source) → DiagramText = { kind: 'flowchart'|'state'|'sequence'|'other', parsed, direction?, nodes: [{ id, label, raw, group?, shape?, focus? }], edges: [{ from, to, label?, raw?, line: 'solid'|'dotted'|'thick', arrow: 'forward'|'none'|'both' }], groups: [{ id, label, raw, nodes, parent? }], notes? }`。`label` 是給螢幕閱讀器的純文字（`$…$` 經 `accessibleText`），`raw` 保留 `$…$`（畫面上用 `mathText` 排成 KaTeX）。
  - flowchart／graph：節點形狀 `[ ]`、`( )`、`{ }`、`[[ ]]`、`(( ))`、`([ ])`、`[( )]`、`{{ }}`、`[/ /]`；連線 `-->`、`---`、`-.->`、`==>`、`<-->`、`--o`、`--x`，標籤 `-- 文字 -->`、`-->|文字|`；鏈 `A --> B --> C`、`A & B --> C & D`；`subgraph id["標題"] … end`（可巢狀；連到 subgraph 的線端點是群組，不是節點）；`;` 分隔；`~~~`（隱形連線，只固定排版）不算連線。圓形節點裡只有「＋」「−」時念「加法點（＋）」；標籤相同的節點加序號（`加法點（＋） 1`、`2`），連線清單才分得出誰是誰。
  - stateDiagram-v2（`state "…" as X`、`[*]` → 起點／終點、`A --> B : 文字`、`state X { }` 群組）與 sequenceDiagram（participant／actor 與別名、訊息、`Note over`）也解析；其他圖型（gantt、pie…）`parsed: false`，只列出雙引號裡的字串當作「偵測到的節點名稱」，畫面上會標明。
  - 輔助：`edgeToText(model, edge)` →「A → B（虛線；標籤）」、`endpointText`、`diagramToPlainText`、`cleanLabel`、`labelToSpeech`。
  - 測試 `diagramText.test.ts`：語法逐項；ch05（27 張）與 ch11b（6 張）的真實 `diagrams.ts` 當 fixture，**節點數、連線數、群組數與真正的 Mermaid 渲染結果**（`g.node`、`path.flowchart-link`、`g.cluster`）逐張相等；全站所有章節與頁面的圖都能解析、連線端點都存在。
- **`DiagramFrame`**：新 props `chart?: string`（Mermaid 原始碼，展開時才解析）與 `textModel?: DiagramText | (() => DiagramText)`（已經有結構的圖，例如系統地圖）；兩者都沒給、或圖還沒畫好（`ready` 為 false）就沒有文字版，`figure` 也沒有 `aria-describedby`。新匯出 `FigureDetails`（惰性 details，Plot 也用）、`DiagramTextBody`（群組、每個節點一行、連線；時序圖另有註記）。**Mermaid 的呼叫端要傳 `chart={chart}`**（`Mermaid.tsx` 的 `<DiagramFrame …>`）。
- **`SystemMap`**：`systemMapText(focus)` 由 `systemMapModel` 產生同樣的結構（3 條泳道 = 群組、17 個方塊加 PLL 輸出 = 18 個節點、21 條連線；本章主角 `focus: true`；e[n] 的成對標籤算一條虛線的 PD → comparator 連線），經 `textModel` 傳給 DiagramFrame。
- **`Plot` 的「看數據」**（`plotTable.tsx`）：`<details class="c-plot-alt">`，`summarizeTraces(data, original)` 每條 trace 一列：名稱、點數、x 範圍（沒有 x 用 x0 + i·dx；類別軸列出第一與最後一個類別）、y 的最小／最大／首值／末值；heatmap 的 y 欄位放 z 的統計、histogram 沒有 y，列內有說明。數字用 `texNum`（4 位有效數字，|x| ≥ 1e6 或 < 1e-4 用 a×10^b；普通的數用文字省 DOM）。**log 軸看的是實際畫出的點**（≤0 已略去），「點數」格註明另略去幾個；下載 CSV 仍是完整的原始資料。軸標題（可含 `$…$`）與「對數軸」寫在表格上方。表格在 `ScrollRegion` 裡（窄螢幕才有鍵盤可聚焦的捲動區）。
- **Plot 的鍵盤工具列**：Plotly 的 modebar 按鈕是沒有 `href` 的 `<a>`，Tab 到不了；`.c-plot-kbar`（`role="toolbar" aria-label="圖表工具"`）提供等價的三顆按鈕：重設視圖（`resetPlotView` → `Plotly.relayout`：layout 給了軸範圍就回到該範圍，否則 `autorange: true`，相當於 resetScale2d）、下載 PNG（`Plotly.downloadImage`，與 modebar 同一組設定）、下載 CSV（`csvName` 當檔名）。一個 Tab 停靠點（roving tabindex，←→／Home／End 移動）；平常用 `.c-sr-only` 的方式藏起來（仍在 Tab 順序裡），聚焦進來才浮在圖的左上角。Plotly 畫好（`status === 'ready'`）才出現。原本的 modebar（含下載 PNG／SVG／CSV）保留。按鈕的可見文字是「重設視圖」「PNG」「CSV」，名稱用 `aria-label`（「下載 PNG」「下載 CSV」）；可見文字不寫「下載 CSV」，是為了不和 ExperimentShell 的「下載 CSV」按鈕在 `getByText` 裡撞名。

## 2026-10-19 新增：測試工具 `src/test/`（maint-tests）

jsdom 測試共用的 mock、渲染包裝與 KaTeX 斷言。寫法與規則見 `docs/dev-conventions.md` §6「測試怎麼寫」，CI 見 §8「CI」。`vite.config.ts` 的 `test.workspace` 把 `src/**/*.test.ts` 放進 `node` project（setup：`src/test/setup.node.ts`）、`src/**/*.test.tsx` 放進 `jsdom` project（setup：`src/test/setup.jsdom.ts`）。

- **`src/test/mocks/plotly.ts`**：假的 `plotly.js-cartesian-dist-min`。`plotlyMock`（`react`／`newPlot`／`purge`／`toImage`／`downloadImage`／`Plots.resize`／`Icons`，都是 `vi.fn`）、`plotlyModule()`（`vi.mock` 的 factory 回傳值，ES module 形狀）、`resetPlotlyMock()`。用法：`vi.mock('plotly.js-cartesian-dist-min', async () => (await import('@/test/mocks/plotly')).plotlyModule())`；要比對呼叫時 `import { plotlyMock } from '@/test/mocks/plotly'`，例如 `plotlyMock.react.mock.calls`。每個測試前後的呼叫紀錄由 `setup.jsdom.ts` 清掉（紀錄會抓住 DOM 節點與整組圖資料，整頁的 detached DOM 因此無法回收），各檔不用再寫 `afterEach(() => P.react.mockClear())`。
- **`src/test/mocks/mermaid.ts`**：假的 `mermaid`。`mermaidMock`（`initialize`／`render`／`parse`）、`mermaidModule()`、`renderedCharts()`（到目前為止送進 `mermaid.render` 的原始碼）、`resetMermaidMock()`。`render` 回傳 `{ svg: '<svg id="…"></svg>', diagramType: 'flowchart-v2' }`。要「真的畫出來」的測試（ch09、ch10 的 `diagrams.test.tsx`、各章 `renderMermaidForTest`）不用這個，它們保留自己的 `vi.mock('mermaid', importOriginal…)`。
- **`src/test/renderPage.tsx`**：
  - `renderPage(ui, { url?, mode?, future?, routePath? })`：SettingsProvider（外）＋ MemoryRouter（內）後 `render`，回傳 RTL 的 `RenderResult`。`mode` 寫進 `localStorage['lmspll.mode']`；**沒給就不動 localStorage**（沿用預設的 Beginner，很多區塊會被藏起來，要數圖、數段落請給 `'engineer'` 或 `'research'`）。`future: true` 打開 React Router 的 v7 future flags。`routePath` 把 `ui` 掛在該 `<Route path>` 底下，其他網址顯示 `data-testid="other-page"`。
  - `wrapPage(ui, opts)`：同一組包裝但不 render，回傳元素（給要自己 `render`／`rerender` 的測試）。`setTestMode(mode)`：只設定學習模式。
  - `mountPageOnce(ui, opts)` → `{ container, unmount }`：整章只渲染一次、給同一個 `describe` 的多個 `it` 共用（`beforeAll` 掛載、`afterAll` 卸載）。用 `createRoot` 掛在 `document.body` 底下，RTL 的自動 cleanup 追蹤不到，所以不會在第一個 `it` 結束時被卸載。
- **`src/test/katex.ts`**：`texErrors(root)`（`.katex-error`／`.c-tex-error` 的訊息陣列）、`expectNoTexErrors(root, label?)`、`strictTexReport(root)`（`{ errors, seen }`：把每個公式的 MathML annotation 用 `throwOnError: true` 重新解析，並找 `#cc0000` 紅字——「未定義的控制序列」不會有 `.katex-error`）、`strictTexErrors(root)`、`expectNoStrictTexErrors(root, label?, { requireFormulas? })`、`expectTexParses(tex, label?, { displayMode?, strict? })`（單一字串能以 `throwOnError: true` 解析）。
- **`src/test/releaseDom.ts`**：`releaseDetachedDom()` 清掉 jsdom selector 引擎（nwsapi）的查詢快取，讓卸載後的整章 DOM（約 370 MB）能被 GC；`setup.jsdom.ts` 在每個 jsdom 測試前後呼叫，各檔不用自己寫。
- **沒有搬進來的**：`@/components/plotMath` 的 `applyPlotMath` 記錄器（各章的寫法依目的不同：記 data／layout、記字串、計數）、`@/components/Mermaid` 的替身元件、`chartStrings.testutil.ts`（Ch05 的圖內字串檢查）、`src/pages/formulas/domTestUtils.tsx`（Formulas 頁的 `mountAt`／`q`／`buttonByText`）。這幾個仍在原處；要共用時再提升到 `src/test/`。

## 2026-10-19 新增：Beginner 骨幹路線與精簡參數面板（beginner-backbone，wave 4）

- **`src/app/backbone.ts`**：`BACKBONE: readonly BackboneStep[]`（`{ page, anchor?, until?, title, sections, reading, minutes, experiments }`，順序即閱讀順序；目前 12 步、共 360 分 = 6 小時）、`BACKBONE_MAX_MINUTES`（360）、`backboneTotalMinutes()`、`backboneStepId(step)`（整章的步驟 = 頁面 id，和章節卡片的「已讀」同一格；段落級 = `page#anchor`；兩者都存在 `lmspll.dashboard.done`）、`backboneHref(step)`（`/ch/01?a=ch01-s14`，載入後由 `AnchorDeepLink` 捲過去）、`backboneIndexOf(stepId)`、`backboneProgress(doneSet)` → `{ done, total, minutesDone, minutesLeft, next }`、`resumeTarget(doneSet, lastVisit)` → `{ step, href, kind: 'last-visit' | 'next' | 'start' | 'all-done', index }`、`readLastVisit()`／`recordLastVisit(page, anchor?, at?)`（`lmspll.lastVisited` = `{ page, anchor?, at }`，壞資料或不存在的頁面視為沒有）、`readScrollAnchor(pageId)`（`lmspll.scroll.<pageId>`：純字串的元素 id 或 `{ anchor }`；目前沒有人寫，Dashboard 只是防禦式地讀）、`formatMinutes(min)`（「25 分」「約 1.5 小時」）。
  - `minutes` = `estimateReadingMinutes(reading)`（chapterMeta.ts 的 `READING_RATE`，5 的倍數）。`reading` 是 2026-10-19 以 scratch 腳本 `measure-segments.mjs`（和 `scripts/reading-time.mjs` 同一套計法：Beginner 模式、整頁捲一遍、數看得到的漢字／`.katex-display`／`figure.c-mermaid, figure.c-plot`／`.c-exp`，只是依 h2 的位置切段，章首到第一個 h2 算一段）對 dev server 量的；重量時把腳本的 `--selector`／h2 切段做法補進 `scripts/reading-time.mjs` 即可。
  - `anchor`／`until` 必須是該章原始碼裡的 id（`src/app/backbone.test.ts`：`id="…"` 或 `'…'`，實驗框的 `exp-<id>` 看 `'<id>'`）；ch05 的各節也都有 id（`until: 'ch05-accumulate'`）。測試另外檢查：page 存在且順序沿 registry、同一頁的第二步一定有 anchor、實驗 id 在原始碼且在 `BEGINNER_CONTROLS` 有清單、每步 5–60 分、總和 ≤ 360、resume 邏輯與 storage 讀寫。
- **Dashboard（Beginner）**：`src/pages/dashboard/sections/Backbone.tsx` 的 `BackboneCard({ progress })` 取代 Hero 右側的「從這裡開始」（`Hero` 多了 `aside?: ReactNode`；Engineer／Research 不傳，首頁不變）。DOM：`aside#dash-backbone.dash-start.dash-backbone` → `h2#dash-backbone-title`（「最短路徑：12 步，約 6 小時」）→ `.dash-bb-progress`（已完成 n/N 步 · 還需 …）→ `a.dash-bb-resume[data-resume=start|next|last-visit|all-done]` → `ol.dash-bb-steps > li.dash-bb-step[data-step]`（`input.dash-bb-check`（aria-label 經 `accessibleText`）、`a.dash-bb-link`（第 n 步 · Ch01 §1.4–§1.5）、`.dash-bb-title`（`Rich`）、`.dash-bb-meta`：`.dash-bb-min`、互動實驗數、該頁**最後一步**的 `.dash-bb-quiz`（`useQuizStats(pageId)`：「本章思考題 已答/題數（答對 n）」））。按任何一步的連結或「繼續」都會 `recordLastVisit(page, anchor)`。預設只露出 `BACKBONE_WINDOW`（4）步——`backboneWindow(nextIndex, total)` 取「上一步完成的、下一步與之後兩步」，其餘 `li` 帶 `hidden`（12 個 `li` 永遠在 DOM）；`button.dash-bb-toggle`（`aria-expanded`、`aria-controls="dash-bb-steps"`）切換「顯示全部 12 步」／「只看接下來的 4 步」。這是審查時加的：12 步全列的卡片 1719 px、Hero 左欄只有 690 px，桌機 Beginner 會多出一整個視窗的空白。手機（≤ 760 px，Hero 變一欄）卡片以 `order: -1` 排在標題區之前，DOM 順序不變。樣式在 `dashboard.css` 檔尾（`.dash-bb-*`）。
- **章節卡片／章節表的閱讀時間**：`ChapterGrid` 的 `ReadingTimes({ pageId, compact? })`（`.dash-ch-reading[data-page] > .dash-ch-rt[data-mode]`，目前模式 `.is-current`；`aria-label`／`title` 是「預估閱讀時間：Beginner 145 分、…」）讀 `chapterFrameMeta(pageId).readingMinutes`，沒有資料的頁（Part D、工具頁）不畫；Beginner 的表多一欄「閱讀（B／E／R）」（`td.dash-ch-rt-cell`，`compact`：「B 145 E 180 R 200 分」）。
- **`src/app/beginnerControls.ts`**：`BEGINNER_CONTROLS`（12 個實驗：intro-playground、intro-noise-average、lms-playground、mse-vs-mae、gd-tangent、sign-lms-band、gmac-residue、gmac-signal-flow、gmac-bit-encoding、comparator-lab、polarity-ct-dt、lr-optimizer）、`beginnerControlKeys(id)`（沒有 → `null`）、`normalizeControlKey(s)`、`controlInList(keys, candidates)`。規則見 `docs/dev-conventions.md` §3 第 10 條。
- **`ExperimentShell`**：`partitionBeginnerControls(nodes, keys)` → `{ shown, extra, hidden, matched }`（純函式，測試用；`matched === 0` 時原樣回傳）；Beginner 模式且表裡有這個實驗、而且真的有東西要收時 `.c-exp-controls[data-trimmed="true"]`，收起來的控制項在 `details.c-exp-more`（`summary` 「更多參數（N 個）」、一句提示、`data-testid="exp-more"`；使用者展開後維持，切換模式會重設）。用 `useOptionalSettings()`，`SettingsProvider` 之外全部顯示（既有的單元測試不受影響）。樣式在 `src/components/beginner.css`（由 ExperimentShell import；沒有固定高度、沒有 overflow）。
- **還沒做、要別人做的**：`PageFrame` 換頁時呼叫 `recordLastVisit(entry.id)`（並可在捲動停下時寫 `lmspll.scroll.<pageId>` = 最近的 h2／section id），「從上次離開的地方繼續」才會記到不是從首頁點進去的頁面；ch05 的各節補 `id`（骨幹那一步改用 `until`）；`scripts/reading-time.mjs` 補 `--selector`（或 h2 切段）讓骨幹的分鐘數可以用正式腳本重量。

## 2026-10-19 新增：設計系統（design-system：徽章語意、表格層、設計 token、Sign-off 狀態卡）

### Public API（`src/components/Tags.tsx`；`index.ts` 尚未轉出，先 `import { … } from '@/components/Tags'`）

- `type BadgeVariant = 'exact' | 'approx' | 'research' | 'level' | 'verified' | 'partial' | 'fail' | 'pending' | 'erratum' | 'source' | 'ok' | 'mismatch' | 'na' | 'not-implemented' | 'neutral'`；`BADGE_VARIANTS: readonly BadgeVariant[]`（styles.test.ts 用它核對 components.css 的 `.c-badge--*` 一一對應）。語意表在 `docs/dev-conventions.md` §2.1。
- `badgeClass(variant = 'neutral', extra?: string): string` → `'c-badge c-badge--<variant> <extra>'`（neutral 只有基底）。給 `<a>`、`<button>` 等不是 `<span>` 的元素借徽章外觀時用（sign-off 的 `ErratumTag` 是 `<a className={badgeClass('erratum', 'so-erratum')}>`）。
- `Badge({ variant?, className?, children, ...span })`：靜態徽章（沒有 tooltip、不可聚焦）。
- `TipBadge({ variant?, className?, tip, children })`：`className` 改為選填，新增 `variant`；`ClaimTag`／`ModelLevel`／`SourceTag`／`TestBadge` 都改走 variant（`exact|approx|research`／`level`／`source`（illustrative 加 `is-dashed`）／`verified|partial|fail|pending`），舊的 hook 類別名照舊輸出。
- `BadgeRow({ children, fold = 4, show = 3, label?, className?, ...div })`：一行徽章；子項目數 ≥ `fold` 時只渲染前 `show` 個加一顆 `<button class="c-badge c-badge-more" aria-expanded>`（「+N」↔「收起」，`aria-label` 是「再顯示 N 個標籤」／「收起標籤」）。外層是 `div.c-tag-row.c-badge-row[role=group][aria-label=label][data-folded]`。摺起來的項目不在 DOM 裡（測試數徽章時要先點開）。

### CSS 與 token

- `src/styles/tokens.css`（global.css 第一行 `@import`）：`--fs-2xs…--fs-2xl`、`--space-1…--space-8`、`--bar-w`／`--bar-w-lg`、`--radius-xs`／`--radius-pill`／`--shadow-sm`、`--table-fs{,-sm,-xs}`／`--table-pad-{y,x}{,-sm,-xs}`／`--table-num-inset`／`--table-border`／`--table-head-bg`／`--table-stripe`、`--badge-fs`／`--badge-pad-x`／`--badge-min-h`／`--badge-on-solid`／`--verified`／`--verified-soft`。深色值只有四個（stripe、on-solid、verified、verified-soft），檔內自己在 `@media print` 還原成淺色（print.css 只還原 global.css 的顏色）。`@media (max-width: 480px)` 把表格三層級各縮一級。
- `components.css`「Badge」：`.c-badge` 基底 + `.c-badge--<variant>`（只設 `--b-fg`／`--b-bg`／`--b-bd`／`--b-bd-style`）；`.c-check-ok|mismatch|n\/a|not-implemented`（ExperimentShell 的交叉比對 chip）和同名 variant 共用同一條規則。`.c-badge-more` 是按鈕版。
- `components.css`「Table」：`.c-table`（與 `.c-metric-table`、`.c-symbols table`、`.c-derivation-table`、`.so-pillars`／`.so-plan`／`.so-corner-table`）的橫線、斑馬紋、`.formula` 欄、`.c-table--sticky`；`.page :is(…)` 三個層級清單把各頁表格 class 的字級／內距對映到 token（清單裡只能放單一 class 或 `.x table`，複合選擇器會和章節 CSS 同特異度而輸掉；styles.test.ts 檢查）。
- `styles.test.ts` 新增：token 存在與單調、global/components 沒有字級階上的字面值、徽章只有一個尺寸定義、variant ↔ BadgeVariant 一一對應、實心徽章字色與 verified 青綠的對比度 ≥ 4.5:1（淺深）、tokens.css 的列印還原、表格層的 `:where()` 與清單形式、signoff.css 不再自己定義 pill。`parseCss` 現在會略過 `@import`。

### Sign-off §1（`src/pages/signoff/sections/S1Matrix.tsx`、`signoff.css`）

- 每個判準是一張狀態卡 `div.so-check.so-check--<status>[data-check][data-status][role=group][aria-labelledby]`：左色條（`--bar-w-lg`，顏色跟 `--so-state`：pass 綠、fail 紅、waived 琥珀、in-progress 藍、not-started 灰虛線）＋ 圓形圖示 `.so-check-mark`（○ ◐ ✓ ✗ W，`aria-hidden`）＋ 原本的 `<select class="so-status">`（鍵盤：Tab 進去、↑↓ 換狀態）。狀態仍存 `localStorage` `lmspll.signoff.review.v1`。
- 常駐進度摘要 `div.so-sticky[role=status][aria-live=polite][data-testid=so-sticky][data-verdict]`：`position: sticky; top: var(--topbar-h)`（不是 fixed，列印不必另外隱藏），顯示「已判定 N／M（通過＋未通過＋豁免）」「未通過 K」（`.is-bad`）「缺理由 J」（`.is-warn`）「已關閉」與一條細進度條。
- 「出處」那一格用 `BadgeRow`（規格段落 + 勘誤徽章；≥ 4 項會摺疊）；各 case 狀態數表加 `c-table so-summary-table` 與 `<caption>`。測試在 `sections/S1Matrix.test.tsx`。

## 2026-10-19 新增：模型標示、PVT corner 表、DTC 範圍預算、GOS D = 0 定理（depth-small）

- **`src/app/chapterMeta.ts`**：`ChapterModelId = 'L0'…'L5' | 'frozen-weight' | 'single-tone' | 'mean-field'`、`ChapterModel { id; label; assumes }`、`CHAPTER_MODEL_CATALOG`（全站一致的 label／assumes）、`chapterModel(id, assumes?)`；`ChapterFrameMetaInput.models: ChapterModel[]`（每章 1–4 個）。`ChapterInfoStrip` 在「驗證」之後多一項 `li[data-item="models"]`（`.c-chinfo-models[title]`，每個模型 `.c-chinfo-model[data-model]`；`modelsTooltip(models)` 產生純文字 tooltip，經 `accessibleText`）；樣式在 `src/components/ChapterInfoStrip.css`。
- **`FormulaEntry.assumes?: string`**（`src/data/types.ts`）：`/formulas` 登錄表（`RegistrySection`）的 `.fr-reg-model[data-model-source="formula"|"chapter"]`；`formulaModelText(row)` 回傳 `{ text, fromChapter } | null`（公式自己的 `assumes` → 該章 chapterMeta 的 `models` 標籤 → 工具頁 null）。`assumes` 也進搜尋的 haystack。
- **`src/simulation/models/dtc.ts`（附加）**：`dtcRangeBudget({ tVcoFs, calRangeFrac?, inlPeakFs?, headroomFrac?, bits? })` → `{ maxCompFs, rangeFs, t0Fs, lsbFs, jitterRmsFs, codes, bits }`；`dtcLsbFs(rangeFs, bits)`、`dtcBitsFor(rangeFs, lsbTargetFs)`、`dtcQuantizationJitterRms(lsbFs) = Δ/√12`、`dtcEffectiveSigmaV(σ_v, Δ)`、`dtcKqRatio(σ_v, Δ)`；`dtcCompensation({ w, x, t0Fs, lsbFs, bits, rounding? })` → `{ wantFs, wantCode, code, delayFs, errorFs, saturated, dEdw }`（夾住時 `dEdw = 0`）；`dtcCompensationStats(xs, o)` → 飽和比例與量化誤差的 RMS／平均。`#region core:`：`dtcRangeBudget`、`dtcQuantizationJitter`、`dtcCompensation`。Ch04 §5b（`sections/DtcRange.tsx`、`experiments/DtcRangeExperiment.tsx`，實驗 id `gmac-dtc-range`，純函式 `dtcRangeAnalytic`／`dtcRangeMonteCarlo`／`dtcSaturationFractionAnalytic`）、F-04.19／20、HC-04.9／10、圖 `DTC_RANGE`（§5b）。
- **Sign-off §4b**（`src/pages/signoff/sections/S4bPvt.tsx` + `S4bPvt.css`）：`PvtParams`／`PVT_DEFAULT`、`pvtEffects(p)`（σ_v → K_q、增益倍率 → `inversionBands` 帶緣與 `κ = 12·gosHarmonic`、溫度 → Δa）、`pvtCornerSpecs(rows)`（等效 `σ_v/κ`、θ = 0，讓 `cornerJudge` 算 `K = K_q·κ`）、`pvtTable(p)`（五項判準 + `settleFromPoles(g, d, δ_tol/|Δa|)` 的重新收斂 + 斜坡落後 `r/g`）、`pvtFeasible(p)`（`cornerFeasibleScan`）、`CHART_PVT_EFFECTS`；F-SO.14、HC-SO.7（`d = 0` 的封閉式）。整合待辦：`SIGNOFF_CHARTS`、`shared.tsx` 的 TOC、`index.test.tsx`／`handcalcs.test.tsx` 的計數（見 wave 4 回報）。
- **GOS D = 0 定理**（`src/pages/case-sspll/gosTheorem.ts`，純函式）：`harmonicWeight(m)`、`harmonicNumber(M)`、`harmonicTailWeight(M)`、`gosKernel(loop, f)`、`gosTypeIPositive(K, β, M?)`、`gosLipschitz(loop, N?)` → `{ Lg, sumN, tail, N, rhoMax, residualErr, tailBounded }`、`gosKernelMin(loop, Lg, nf?)`、`gosPartialSum(loop, β, M)`、`gosCertificate(loop, { betaMin?, betaMax?, M?, nf?, N?, maxSteps? })` → `GosCertificate { ok, reason?, Lg, LamM, gMin, tailWeight, tailLower, steps, worstLower, worstAt, minStep, failAt?, lipschitz }`、`gosPointCertificate(loop, β, M?, lip?, gMin?)`（HC-CS.10）。`#region core:`：`gosTypeIPositive`、`gosLipschitz`、`gosCertificate`。Python 鏡像 `analysis/sspll/golden/sspll_golden/gos_certificate.py`（`typeI_positive`、`lipschitz`、`kernel_min`、`partial_sum`、`certificate`、`point_certificate`）、`tools/gos_certificate.py` → `results/gos_certificate.json`、`test_sspll_gos_certificate.py`；`gosTheorem.test.ts` 逐項比對。案例頁 §7b（`sections/S07bTheorem.tsx`）、F-CS.24／25、HC-CS.10（排在 HC-CS.5 之後，頁面順序）、圖 `gos-theorem`；目錄的編號改寫在標題裡（`ol.cs-toc.cs-toc-labeled`，`list-style: none`）。推導全文 `docs/analysis/sspll-gos-d0-theorem.md`。


## 2026-10-19 新增：wave 4 整合（integration）

- **ExperimentShell 已接上分享網址**：`useExperimentUrlSync` 在函式本體、preset 的 `<select>` 改呼叫 `url.loadPreset(p)`、工具列末端固定放 `<CopyLinkButton>`（沒有 seed、preset 的實驗也有，所以工具列不再有條件）。`ExperimentPreset.id?` 已加；各章把 `PresetEntry` 轉成 `ExperimentPreset` 時一律帶 `id: p.id`（分享網址的 key 才不會因為改名失效）。測試見 `ExperimentShell.test.tsx` 最後一個 `describe`。
- **`ScrollRegion` 的 `data-tiny`**：橫向只超出 1–6px（`TINY_OVERFLOW_PX`）時標 `data-tiny="true"`、`overflow-x: hidden`（`components.css`）、不給 `tabIndex`——和 formulas 的 `TableWrap` 同一個規則。任何走 `ScrollRegion` 的表格、程式碼區塊都不會再有「只能捲幾 px」的捲軸；`scroll-audit` 的 TINY 以此為準。
- **`@/components` 轉出** `Badge`／`BadgeRow`／`badgeClass`／`BADGE_VARIANTS`（`Tags.tsx`）。各頁的勘誤小標記（ch00、ch07、papers、formulas）、`c-prereq-badge`、`c-handcalc-badge` 已改用 `badgeClass(...)`，自己的 CSS 只留 margin 與連結的 hover。
- **`modelAssumes(...ids)`**（`src/app/chapterMeta.ts`）：`FormulaEntry.assumes` 的預設文字，見 dev-conventions §5.1。
- **`toFixedClean(x, digits)`**（`src/components/format.ts`，從 `@/components` 轉出）：同 `toFixed`，但四捨五入成 0 的負數不印負號。教學頁字串裡要印固定小數位的數字、而且數值可能是很小的負數時用它。
- **測試**：`package.json` 多了 `test:node`（`vitest run --project node`）與 `test:jsdom`。非 maint-tests 擁有的 jsdom 測試也改用 `src/test/` 的 plotly／mermaid 假模組、`expectNoTexErrors`、`renderPage`／`wrapPage`（樣板見 dev-conventions §6.1）；`src/pages/formulas/domTestUtils.tsx` 的 `PLOTLY_STUB` 已移除。
- **`PageFrame` 換頁時 `touchLastVisit(entry.id)`**（`src/app/backbone.ts`）：只記 Beginner 骨幹路線上的頁面、同一頁已有錨點（Dashboard 步驟連結記的）就保留，所以走到路線外的頁面不會蓋掉「從上次離開的地方繼續」的位置。
- **`DiagramFrame` 的文字版**：`<Mermaid>` 現在把 `chart` 傳給 `DiagramFrame`，每張 Mermaid 圖都有收合的「文字版」，`figure` 的 `aria-describedby` 指到它（展開才解析節點與連線）。
- **jsdom 測試的網址會被還原**：`ExperimentShell` 載入 preset 時用 `history.replaceState` 把 `?a=exp-…&p=…` 寫進 `window.location`，jsdom 的 location 在同一個測試檔的測試之間不會自動還原，下一個測試掛載實驗時會讀到上一個測試載入的 preset。`src/test/setup.jsdom.ts` 因此在每個測試之後把 location 還原成 `/`；需要特定網址的測試請在測試（或 `beforeEach`）裡自己設定，不要放在模組層級。
- **Sign-off §4b 的位置**：`S4Cases` 多一個 `afterCorner` 插槽，`index.tsx` 傳 `<S4bPvt />`，所以頁面順序是 §4 → §4b → §5…；`CHART_PVT_EFFECTS` 在 `diagrams.ts`（`SIGNOFF_CHARTS` 共 9 張），`HC-SO.7` 在 `handcalcs.ts`（陣列順序 = 頁面順序，ID 排序後連號）。
- **`markTinyScroll(root)`**（`src/app/a11yEnhance.ts`，由 `watchA11y` 在內容變動與視窗縮放時呼叫）：各章手寫的 `<div className="table-wrap">` 橫向只超出 1–6px 時標 `data-tiny="true"`，`components.css` 對它設 `overflow-x: hidden`——和 `ScrollRegion` 同一個規則，所以全站不再有「只能捲幾 px」的橫向捲軸。新寫的表格仍建議用 `ScrollRegion`；公式（`.katex-display`）不套這個規則（隱藏會切掉字），超出時請把式子拆成兩行。

## 2026-10-19 新增：Python → TypeScript 資料邊界的驗證（data-typing，wave 5）

流程與規則在 dev-conventions §6.2；這裡只列 API。

- **`src/data/validate.ts`**：`validateValue(value, schema, defs?)` → 第一個錯誤字串（`$.a.b[3] 原因`）或 `null`；`loadJson<T>(raw, schema | { schema, defs }, 檔名)` 驗證後原樣回傳、失敗丟 `DataValidationError`（`jsonName`／`path`／`reason`）；`parseSchemaDoc(raw)` 檢查 `schemas.json` 本身（不認得的型別、指向不存在 def 的 `$ref`、`optional`／`sameLength` 列了不存在的欄位）。Schema 語言：`'number'`（有限）、`'int'`、`'string'`、`'boolean'`、`'null'`、`'any'`（任何 JSON 值，數值必須有限）、`{ array, length?, minLength? }`、`{ tuple }`、`{ object, optional?, rest?, sameLength?, minKeys? }`、`{ enum }`、`{ oneOf }`、`{ $ref }`。
- **`src/data/golden/schemas.json`**：schema + 盤點表（每個條目：`id`、`paths`／`glob`、`tsType`、`usedBy`、`schema`）。`src/data/golden/schemas.ts`：`WEB_SCHEMAS`（已檢查）、`schemaFile(id)`、`webSchema(id)`、`loadWebJson<T>(id, raw, 檔名)`。`src/data/golden/schema-cases.json`：TS 與 Python 驗證器共用的 45 個測試案例。
- **Python**：`analysis/sspll/golden/tools/web_schema.py`（`check(value, schema, defs)`、`check_web()`、`vector_zero_tolerance_problems(vec)`；直接執行等於檢查全部）；`python3 golden/export_vectors.py --check-web` 呼叫它；`tools/test_web_schema.py`（pytest，51 個）。
- **已接上**：`src/pages/case-sspll/data.ts`（PARAMS／PRED／WORKED／GOS_SCAN／DITHER／DOC_JOINT／DOC_PHOS）、`lazyData.ts`（hpd／signmap，並檢查 `loop` 欄位與請求的迴路一致）、`sections/S07bTheorem.tsx`（gos_certificate）。

## 2026-10-19 新增：PLL acquisition 與校正 enable（depth-fll，Ch14 §14.6b）

- **`src/simulation/models/acquisition.ts`**（純函式、無 React／DOM；worker 可呼叫 `runAcquisition`、`acquisitionTimeline`、`acquisitionMonteCarlo`）。時間單位 reference 週期、頻率 Hz、相位誤差 fs；模型假設見 `docs/assumptions.md` §2a 第 8 點。
  - 參數 `AcqParams`（`DEFAULT_ACQ`：4 GHz、M = 4、K_vco = 2.5 MHz/LSB、g_f = 3.2 ⇒ K_f = 5×10⁻⁴、Δf_0 = 80 MHz、f_tol = 1 MHz、σ_f = 0.1 MHz、N_ld = 32、f_unlock = 4 MHz、N_ul = 16、f_BW = 320 MHz、sine PD、σ_θ = 100 fs、θ_0 = 25 ps、θ_max = 2 ps、N_pl = 32、W = 512、rms_max = 100 fs、DTC 10 bit／ε_cal 0.2、`dtcGainsFs: [w_0, a_0]`、`dtcXRange: [−1, 1]`、16384 週期、`blockN = 1024`）。
  - 基本量：`fllGain(p)` = K_vco g_f/(M f_ref)、`fllGainLsbFor(kF, p)`（實驗的 K_f 控制項反推 g_f）、`tVcoFs`、`phaseLoopGain`（1 − exp(−2π f_BW/f_ref)）、`rampFsPerCycle(dfHz, p)`（Δf/(M f_ref²)）、`pdCharacteristic(θ, T, shape)`、`wrapTheta(θ, T)`。
  - 封閉式（F-14.22–F-14.25）：`fllCyclesToTol`／`fllLockCycle`（n_c、n_FL = n_c + N_ld − 1）、`lockDetectInWindowProb`／`lockDetectFalseAlarm`／`lockDetectMiss`（erfc／log1p）／`expectedRunLength`（(1 − pᴺ)/((1 − p)pᴺ)）、`lockDetectMeanCycle`（有雜訊時平均宣告頻率鎖定的週期：renewal 近似 λₙ = 1/E[T_N](pₙ)、E[n_FL] ≈ Σₙ exp(−Σ_{m≤n} λₘ)；和 MC 差約 1%，測試以 4·se + 1% 判定；單一視窗 pᴺ = ½ 的點估計會高估一倍以上）、`slipBoundary`（T_vco/4、T_vco/2、g_p T_vco/(2π)、Δf_limit）、`slipProbPerCycle`、`steadyStateThetaRms`（σ_θ√(g_p/(2 − g_p))）、`effectivePhaseGain`（sine 的弦斜率 g_p sin x/x）、`phaseLockCycles`、`settleCycles`、`dtcWorkingPoint`（接 `dtc.ts` 的 `dtcRangeBudget`／`dtcCompensation`）、`acquisitionAnalytic(p): AcqAnalytic`（全部封閉式，含 sine 上界 `nEnableBound` 與 `lockBlocks = ⌈(nEnable + 1)/N⌉`）。
  - 模擬：`acqStep(ctx, p, d, noise, log)`（一個 reference 週期：量測與計數 → FLL 或相位迴路（wrap = slip）→ phase-lock 計數與 rms 環形視窗 → 轉移）、`runAcquisition(p): AcqResult`（`df`／`theta`（ACQ 期間 NaN）／`state` 逐週期、`events`、`segments: { state, from, to, reason }`、`summary: { freqLockCycle, phaseLockCycle, settleCycle, enableCycle, lockBlocks, slips, unlocks, holds, dtcOk, dtcReason, relockCycles, relockBlocks, dfHandoffHz }`；`enableCycle` 是觀察到條件的那個週期，CAL 從下一個週期開始）、`acquisitionTimeline(p)`（σ = 0 的確定性版本）、`acquisitionMonteCarlo({ config, runs, nTrace? })`（enable／freqLock 的平均與 95% CI、每個 run 的 lockBlocks、FLL 平均軌跡 vs (1 − K_f)ⁿΔf_0 的最大 z）。`ACQ_STATES`／`ACQ_STATE_LABEL`。
  - `#region core:`：`fllGain`、`pdCharacteristic`、`fllClosedForm`、`lockDetectStats`、`slipBoundary`、`phaseLockClosedForm`、`dtcWorkingPoint`、`acquisitionAnalytic`、`acqStep`。
- **Golden**：`golden/lms_pll_golden/acquisition.py`（同名函式的 snake_case 版本；`AcqParams` dataclass、`run_acquisition(p, rng)`、`acquisition_timeline(p)`）、`golden/test_acquisition.py`（`test_S14b_*`，無 T-id）、vector `golden/vectors/acquisition_timeline.json`（封閉式 rel 1e-9 + abs 1e-12；週期數、block 數、次數與 1／0 旗標（`dtc_ok`、`dtc_bad_ok`：Vector schema 只收有限數值，布林寫成 1／0）用 abs 0.5 ⇒ 必須相等，abs > 0 也滿足「期望值為 0 要有 abs」；含線性／sine／失鎖事件的確定性時間表與 HC-14.10 的 σ_f = 0.4 MHz 例）；TS 端 `src/simulation/models/acquisition.test.ts` 逐 key 比對，另以 MC 的 CI 對照線性模型。
- **Ch14 §14.6b**（`src/chapters/ch14/sections/S7bAcquisition.tsx`，id `ch14-acquisition`，排在 §14.6 與 §14.7 之間）：F-14.22–25、HC-14.9–11、圖 `CHART_ACQ_PATH`（acquisition 路徑）與 `CHART_ACQ_SM`（狀態機，畫成 flowchart）、確定性時間表的表格、兩題思考題、符號表附加 12 列。§14.7 的 `CalStateMachineExperiment` 改用模型：`lockBlocks = runAcquisition(...).summary.lockBlocks`、失鎖視窗長度加上 `relockBlocks`；新增「Acquisition」控制群（K_f、f_tol、σ_f、N_ld、θ_max、N_pl、W、rms_max、f_BW、PD 形狀、失鎖跳變 Δf_loss）、acquisition 時間軸的兩張圖、指標與事件；Analytic 欄同時列 acquisition（無雜訊模擬 vs 封閉式，線性 |差| ≤ 1 週期、sine 落在 [線性, 弦斜率上界]）與 TRACK RMS。presets `src/data/presets/ch14-acq-*.json`（params 的 `acq` 子物件是 `Partial<AcqParams>`，其餘是 `CalSmParams`）。

## 2026-10-19 新增：章節共用元件 `src/components/chapter/`（maint-dedup，wave 5）

各章原本各寫一份的小元件（勘誤、帶入手算、方塊圖外框、頁內跳轉、texNum）收進這個資料夾，由 `@/components` 轉出；樣式在 `src/components/chapter/chapter.css`（全站一致，章節 CSS 不必也不該再寫）。規則與替換對照表見 `docs/dev-conventions.md` §1.6–§1.7，新增一章的流程見 `docs/dev/new-chapter.md`。

- **`ChapterErratum({ id, children?, note?, detail? })`**：行內「勘誤 Exx」徽章，就是 `ErratumLink`（連到 `/verification?e=Exx` 的卡片、提示是嚴重度與區域）加三種附註：`children`（ReactNode）與 `note`（純文字，`$…$` 以 KaTeX 排版）顯示在徽章裡面（`：附註`），`detail` 是較長的說明，放在徽章後面（`span.c-erratum-wrap > a + span.c-erratum-detail`，不是連結的一部分）。原本 Ch03／Ch04／Ch10／Ch11 的 `note`／`title` 是滑鼠移上去才看得到的提示，現在改成直接顯示（Ch10 兩處與徽章旁的正文重複，直接拿掉）。
- **`ChapterErratumNote({ id, children })`**：區塊版（Ch00 的做法）：`aside.c-erratum-block[data-erratum-block]`，裡面是徽章、本章怎麼處理這條勘誤，以及可展開的「官方修正文字」（`errata.json` 的 `correction`；沒有就不畫 `details`）。
- **`ChapterHandCalc({ id, defs, children?, tail? })`／`bindHandCalc(defs, { tail? })`／`HAND_CALC_DEFAULT_LEAD`／`HAND_CALC_HOWTO_TAIL`**：`div.c-chapter-hand[data-handcalc] > p.c-chapter-hand-lead（<strong>換你算：</strong> + 引言）+ HandCalc`。`children` 是引言（字串時 `$…$` 以 KaTeX 排版，沒給用預設句），`tail` 接在引言後面的固定句子（Ch11／Ch11b 共用常數 `HAND_CALC_HOWTO_TAIL`：`bindHandCalc(HANDCALCS, { tail: HAND_CALC_HOWTO_TAIL })`，不要再抄一份字串）。id 找不到時丟錯（原本 Ch13 會默默回傳 null）。每章 `common.tsx` 一行綁定：`export const Hand = bindHandCalc(HANDCALCS)`。
- **`HandLink({ id, children?, className? })`**：連到本頁 `handcalc-<id>` 的 `AnchorLink`（`?a=` 深連結，不是 `href="#…"`）。
- **`ChapterFig({ chart, label?, kind?, caption?, richCaption?, ariaLabel?, id?, className?, dataAttrs?, children?, walkLabel? })`**：Mermaid 圖 + 圖說 + 導讀。圖說是共用 `Mermaid` 的 figcaption：`label｜（kind）｜caption`（`$…$` 以 KaTeX 排版；`$` 不成對時丟錯）；圖說是 JSX 時用 `richCaption`（圖下方的 `p.c-figcaption.c-chapter-fig-richcap`，圖號粗體；Ch09 的做法）。`children` 是「怎麼看這張圖」的導讀：`div.c-chapter-fig-walk > span.c-chapter-fig-walk-label + div.c-chapter-fig-walk-body`，`walkLabel` 換標籤文字，`false` 不畫標籤。`dataAttrs` 加 `data-*`（測試與審查腳本的 hook）。圖的查表（依 id 找 chart、圖號、圖說）仍是各章 `diagrams.ts` 的事。
- **`FigRef({ label, target?, className?, dataAttrs? })`**：正文提到某張圖；沒有 `target` 是 `strong.c-figref`，有 `target`（圖外框的 id）是捲到那張圖的 `JumpTo`。
- **`JumpTo({ target, children, className?, onJump? })`／`jumpToId(id)`**：長得像連結的頁內跳轉按鈕（`button.c-jump[data-jump]`）；都經 `scrollToElement`：先展開祖先 `<details>`（Beginner 的推導框、Ch04 的 Part 2）、扣掉 topbar、聚焦並標示目標，之後 2 秒內補償晚到的版面位移。原本各章的 `scrollToId`（直接 `scrollIntoView`）不會展開祖先、不聚焦。目標不存在時 `jumpToId` 回傳 false、不丟錯。
- **`texNumber(x, digits = 4, { paren?, nan? })`／`makeTexNum(預設位數, opts)`**：章節正文與表格用的「數字 → TeX」（`fmt` 的有效位數規則、`1.2e-7` → `1.2\times10^{-7}`、±∞ → `\infty`、NaN 預設 `\text{—}`）。和 `@/components` 的 `texNum`（`handcalcMath.ts`，HandCalc 的帶入過程用，5 位有效數字）不同。`src/components/format.ts` 沒有 texNum；放在這裡是因為它依賴 `simulation/core` 的 `fmt`。
- **`sectionIdReport(root)`／`isChapterSectionId(id, ch)`**：段落 id 檢查（`{ missing, duplicates, count }`）；章節 smoke test 在 Research 模式渲染後呼叫，`missing` 與 `duplicates` 都要是空陣列。
- **測試**：`src/components/chapter/chapter.test.tsx`、`texNum.test.ts`、`sectionIds.test.ts`；章節資料夾的標準結構與「不自寫共用元件」由 `src/data/chapterTemplate.test.ts` 檢查（含範本產生器 `scripts/new-chapter.mjs`），渲染後的段落 id 由 `src/data/chapterTemplate.dom.test.tsx` 檢查。
- **測試裡的 Mermaid 替身**：`ChapterFig` 直接 import `../Mermaid`，不經 `@/components` 這個桶；要把 Mermaid 換成替身的測試，替身要換在 `vi.mock('@/components/Mermaid', …)`（Ch06、Ch12、Ch14 的 `diagrams.test.tsx` 的做法），換 `@/components` 的 `Mermaid` 欄位不會影響 `ChapterFig`。

## 2026-10-19 新增：非理想 comparator——hysteresis 與 metastability（depth-hysteresis，wave 5）

Ch05 §5b（`src/chapters/ch05/sections/NonIdeal.tsx`，id `ch05-nonideal`，排在 §5 與 §6 之間）、Comparator Lab 的 `h`／`ε` 控制項、blockLms 的 `comparator` 選項與 golden vector `comparator_hysteresis` 共用同一個模型（`docs/assumptions.md` §2a 第 9 點）。

- **`src/simulation/models/comparator.ts`（檔尾，`#region core:*`）**：
  - `comparatorTransitions(s, σ, h, ε, qPrev, θ=0) → { plus, minus, meta }`：給定上一個輸出的三種結果機率（有效門檻 `θ − qPrev·h`、窗 `|e − θ_a| < ε`）；`h = ε = 0` 時 `plus = pPlus(s, σ, θ)`。
  - `comparatorChain(s, σ, h, ε, θ=0) → ComparatorChain`：latch 狀態的兩狀態 Markov chain 平穩統計（`tUp`、`tDown`、`nu`、`piPlus`、`meanOut`（E[y]，metastable 算 0）、`pMeta`、`varOut`、`beta`、`cov1`、`varInf = lim Var(S_N)/N`、`stuck`）。解析一律是 drop 政策。
  - `kqHysteresis(σ, h)`、`nuHysteresis(σ, h)`（F-05.22）、`metaProb(s, σ, ε, θ)`、`metaWindowAfter(ε0, T, τm)`（F-05.24）、`kqMetaDrop(σ, ε)`（F-05.25）、`chainSlope(σ, h, ε, θ, s)`（5 點中央差分；純遲滯／純 drop 時與封閉式相對差 < 1e-9）、`nonidealSummary(σ, h, ε, θ) → { chain, slope, slopeRatio, noiseFactor, kqEff, kqEffRatio, infoRatio, nRatio, nu, pMeta }`（s = θ 的設計量；F-05.26）。
  - `chainSumMoments(N, chain)`（F-05.23；`SumMoments` 加 `nEff = N²Var(y)/Var(S_N)`）、`chainSumPmf(chain, N, workLimit)`（`(狀態, 和)` 上的 DP，只掃平均 ± 12 SD 的窗，工作量約 16√varInf·N^1.5，超過回傳 null）、`directionExactChain(chain, N)`、`directionCltChain(chain, N)`（有 drop 時格點間距 1、切在 ±½）、`samplesForConfidenceChain(chain, target)`、`directionCurveChain(...)`（N ≤ 120 精確、其餘 CLT；`evenN` 空著）。
  - `runComparatorMC`／`runComparatorSweep` 的參數多了 `h?`、`eps?`：任一 > 0 就改走帶 latch 狀態的 sample-level 路徑（`createNonidealStepper`；結果多一個 `nonideal: { chain, exact, metaCount, lattice }`，histogram 的期望值用 DP 的 pmf 或 CLT；sweep 每點的 trials 以 2e6/N 為上限、N > 4e6 略過）；`h = ε = 0` 與原本逐位元相同。輔助：`latticeEdgesSpaced(N, mean, sd, 1|2)`、`binnedPmf(pmf, offset, edges)`。
  - 型別：`MetaPolicy`／`META_POLICIES`／`META_POLICY_LABEL`、`ComparatorStep`、`ComparatorChain`、`NonidealSummary`、`ChainSumMoments`、`ChainSumPmf`、`NonidealMcInfo`。
- **`src/simulation/models/blockLms.ts`**：JSON 多一個 `comparator: { hysteresis_fs, meta_window_fs, meta_policy: 'drop' | 'hold' | 'late' }`（預設 `0 / 0 / 'drop'`；strict schema）。內層迴圈在 `h > 0 || ε > 0` 時經 `nonidealOut(e)`（`#region core:blockLmsComparatorModel`：latch 狀態、late 的 `lateQ` 晚一拍乘到 `x_ref[n+1]`，trace 的 `q` 可能是 0 或 ±2；bug 編碼時 −1 算 0）；解析量多一個可選的 `analytic.comparatorModel`（`slopeRatio`、`noiseFactor`、`nu`、`pMeta`、`kqEffRatio`；`g`、`p`、`σ_w` 仍以理想 K_q 計算，另加兩句警告與一句假設）。預設設定的 `warnings`／`assumptions` 不變。Models 頁 `modelText.ts` 尚未有這兩句警告的 LaTeX 樣板（只在啟用選項時出現）。
- **Comparator Lab（`src/chapters/ch05/experiments/labModel.ts`、`ComparatorLab.tsx`）**：`LabCase` 多 `h`、`eps`；`isNonideal(c)`；`analyzeCase` 在非理想時改用 chain（`nonideal: { chain, summary, exactSplit, closedSlope, nEff }`；精確 DP 的主執行緒上限 `LAB_DP_WORK_LIMIT = 6e7`，N = 10001 約 0.1–0.2 s，超過改用 CLT 並警告）；`mcConsistency` 在非理想時 `plus = null`（樣本相關，不比 +1 的總計數），判對與 tie 的計數仍用精確 Binomial 接受域；preset 參數多 `h`、`eps`；偶數 N 的連續性修正圖在非理想時不畫。
- **Golden**：`golden/lms_pll_golden/comparator.py` 的 `nonideal_transitions`／`nonideal_chain`／`kq_hysteresis`／`nu_hysteresis`／`meta_prob`／`kq_meta_drop`／`chain_slope`／`nonideal_summary`／`chain_sum_variance`／`chain_sum_pmf`／`direction_exact_chain`／`direction_clt_chain`、MC 用的 `mc_nonideal_sums`、小的 block Sign-LMS `sign_lms_nonideal`；`golden/test_comparator_nonideal.py`（`test_S5b_*`，無 T-id）；vector `comparator_hysteresis.json`（rel 1e-12 + abs 1e-15；數值微分的斜率與 K_eff 相關的 key rel 1e-9；DP 的 `mix_exact_*` rel 1e-10）。
- **Ch05**：F-05.21–26（`formulas.ts`）、HC-05.9（遲滯，claim 為 approx：K_eff 與 N(h)/N(0) 用 F-05.26）、HC-05.10（決策窗）、綜合題維持 HC-05.8（手算題 id 對外是網址 `/workbook?hc=…`、`#handcalc-…`，新增的題目一律接在後面編號，不可為了頁面順序改號；`HANDCALCS` 照 id 排序，頁面順序是 1–7、9、10、8）、圖 `nonidealCmp`（`CHART_NONIDEAL_CMP`，第 18 張）、符號表多 `h, θ_a`、`η`、`t±, π₊`、`ν`、`ε, τ_m, T`、`P_meta, N_meta`、`y_n`、`K_q(h), K_eff`；presets `comparator-hysteresis-03sigma`、`comparator-metastable-window`。
- **Comparator Lab 的 Analytic 欄（§5b，h 或 ε > 0）**：`NonidealAnalysis` 另有 `dpMoments: { mean, variance } | null`——同一次精確 DP（`chainSumPmf`，只算一次）的 pmf 直接加總出的 $E[S_N]$、$\operatorname{Var}(S_N)$。`ok` 需要三組**獨立**方法都一致：DP 的矩 vs F-05.23 的封閉式（相對 $10^{-9}$）、純遲滯／純 drop 的封閉式斜率（F-05.22／F-05.25）vs chain 的 $E[y]$ 數值微分（相對 $10^{-7}$）、精確 DP vs CLT（Markov 變異數）的 $P(\text{判對})$（同一條 tie rule，差 $\le 1/\sqrt{N_{\mathrm{eff}}}$）；$N$ 太大沒有 DP 時只比斜率並註明。Monte Carlo 欄的 metastable 比例容差是二項 SE 乘 $\sqrt{(1+\nu)/(1-\nu)}$（latch 狀態造成的相關，近似）。

## 2026-10-19 新增：Unified Lab 的使用者架構——regressor 正負號、8 相 PMUX + GOS 的 9 個權重、三階 CPPLL（lab-architecture，wave 5）

`/lab` §5b（`src/pages/lab/sections/S3bUserArch.tsx`，h2 `lab-s5b`、小節 `lab-s5b1`／`lab-s5b2`／`lab-s5b2-example`／`lab-s5b3`，排在 §5 與 §6 之間）。模型假設與限制見 `docs/assumptions.md` §4 的「wave 5：/lab 的使用者架構」與改寫過的 Lab 正負號那一條。

- **`LabParams` 新欄位**（預設值維持既有行為：`DEFAULT_LAB_PARAMS` 與既有 preset 的數字一位都不變）：`regressorSign: 'spec' | 'legacy'`（預設 legacy；spec = §2a 的 `x = s/M ≥ 0`）、`architecture: 'gos_only' | 'pmux8_gos'`（預設 gos_only）、`pmuxOrder: 'fcw' | 'random'`、`phosRmsFs`（PHOS 圖樣的 RMS）、`muPhosFs`（PHOS 的步長）、`pllPmDeg`、`pllP3Ratio`（CPPLL 的 PM 與第三極點比）；`PllKind` 多 `'cppll3'`。`labParamErrors` 擋 `pmux8_gos` + iid ±1、CPPLL 的 `PM + arctan(1/r_p) ≥ 89.5°`。
- **兩個引擎**：`usesLegacyEngine(p)`（legacy ∧ gos_only）⇒ 照舊由 `blockLms.ts` 的 `runBlockLms` 執行；其餘組合由同檔的 **`prepareLab(p, design, { blocks? }) → LabPrepared`**（normalization 預掃描整段 record、GOS 的解析量與 blockLms.prepare 同一套定義、`pmux8_gos` 另算 `MimoAnalysis`）與 **`runLabLoop(pr, { windowBlocks?, meanField?, trace?, quantize?, untilBlock? }) → LabLoopResult`**（`w[j]`、`wPhys[j]`、`G[j]`、GOS 的 `metrics`、`perWeight`、`phosRmsFs`／`phosCommonFs`、穩態視窗含 `phase`、mean-field 平均軌跡）執行。P = 1、legacy 時與 `runBlockLms` 逐位元相同（`unifiedLab.test.ts` 的五個 variant）；spec = 「`a`、`w₀`、`c₃` 變號的 legacy」的鏡像（逐位元）。`runPipeline`／`analyzeLab`／`fcwPoint`／`runMcChunk` 自動分流；`PipelineResult` 多 `engine: 'blockLms' | 'labLoop'` 與 `mimo: PipelineMimo | null`。
- **8 相 PMUX 的序列**：`pmuxFrac(frac) → { int, frac8 }`（`⌊8α⌋` 與 `8α mod 1`）、`codeFrac(p)`（DSM 實際跑的小數）、`PMUX_PHASES = 8`、`PMUX_WEIGHTS = 9`、`GOS_INDEX = 8`、`PHOS_PATTERN`（seed-7 去共模、RMS 1）、`phosOffsets(rms)`、`labWeightNames(P)`（TeX：`w_{0}`…`w_g`）。code 串流（`#region core:labCodeSource`）：累加器的整數部分 → PMUX 相位 `p[n] = P[n] mod 8`，小數部分 → `x = −r′`（spec；legacy 再乘 −1）；`random` 時加上已知的旋轉 `m[n]`（亂數分流 `createRng(seed).fork('pmux-rotation')`）。delayed regressor 的 one-hot 在第一個 block 的前 `D` 個樣本不累加（和 `x_ref = 0` 一致）。
- **9 個權重的分析**（`#region core:mimoFromSequence`）：`MimoAnalysis { J, Ru, Rpsi, obs: { values, nullDim, lambdaMax, lambdaMin, cond }, eigJ, minReEig, muMaxUniform, rho, stable, tauBlocks, sigmaPred | null, wStarLin, occupancy, commonModeObservable, warnings }`。可觀測子空間由 `R_u` 決定（共模經 `H_PD(1) = 0` 是結構性 null）；`ρ` 是實際 `M = diag(μ_p×8, μ)` 與更新延遲 `d` 的增廣平均模型；`σ` 預測是 dlyap（`P(d+1) ≤ 40`）。
- **交叉比對**：`pmuxChecks({ p, analysis, w, meanField, diverged }) → { meanW, sigma, stability }`（`#region core:pmuxChecks`）：共模不可觀測時 PHOS 先去共模再比；`stability` 在平均模型不穩定時看「可觀測殘差有沒有收斂」（不收斂才一致），這時 meanW／sigma 是 `n/a`。`PipelineMimo.perWeight[j]` 多 `stdObs`（可觀測子空間的標準差）。Monte Carlo：`combineMcMimo(chunks) → McMimoSummary | null`（每個權重的 95% 與 Bonferroni CI、pooled σ、`commonModeRemoved`、ensemble 軌跡）、`mcMimoChecks(summary, p) → { meanW, phos }`（PHOS 殘差 RMS 的 CI 要和預測帶 `[mean-field 偏差, + 後半段平均的估計雜訊]` 重疊）。`/lab` 的 `pipelineCrossCheck` 把 9 權重的 meanW＋stability 併進 Analytic 欄、sigma 併進 Monte Carlo 欄。
- **FCW sweep**：`FcwPoint.mimo: FcwMimo | null`（每點重算 PMUX 序列：`cond`、`nullDim`、`minReEig`、`rho`、`occupancy`、`pmuxRotHz`、`rotInInversionBand`、`peLambdaMin`（每個 block 的資訊矩陣在可觀測子空間上的最小特徵值）、`signFlip`）；`FcwLoop.phosRmsFs`；`PE_FLOOR_REL = 1e-6`。`/lab` 的 `summarizeSweep` 多 `mimoFlips`、`mimoRotInBand`、`mimoUnobservable`、`maxCond`、`worstPhosRms`，`sweepExport` 多 `pmux_*` 欄。
- **同 seed 浮點對照只重跑迴路**（E）：`sweepFcwChunk({ …, twin: true })` 回傳 `twinPoints`（與 `points` 一一對應、只有 `loop` 不同；`fcwPoint(base, frac, opts, design, index, twin)` 的 `twinLoop`）；`runMcChunk({ …, twin: true })` 回傳 `McChunk.twin`（legacy：沿用每個 seed 的 `runBlockLms` 解析量，用 `runLabLoop` 重跑；新引擎：同一份 `LabPrepared` 再跑一次 `quantize: false`）。`codeIndependentOfSeed(p)`：DSM 無 dither、不是 iid、PMUX 不隨機旋轉 ⇒ 新引擎的 Monte Carlo 每個 seed 沿用 `base.seed` 的 prepare（只換 seed，逐位元相同）。`store.tsx` 的 sweep／MC 引擎因此每段只呼叫 worker 一次。實測（dom-eval，`http://localhost:5180`，主執行緒）：FCW sweep 預設格點 25 點＋開閉迴路＋`lab-fixed-point-6bit` 的定點設定 14.4 s → 11.8 s（−18%，25/25 點的浮點對照與「整段 quantize = false 再跑一次」逐位元相同）；Monte Carlo 8 runs：legacy 定點 11.5 s → 10.7 s（−7%），8 相 PMUX 定點 2.5 s → 1.9 s（−24%），8/8 逐位元相同。剩下的成本是浮點迴路本身（迴路占閉迴路 sweep 的大部分）。
- **三階 CPPLL**：`cppll3Loop(wc, pmCtDeg, p3Ratio, loopDelay) → { bL, aL, design: Cppll3Design }`（`#region core:cppll3Loop`；`r_p = √b` 時與 `sspll.ts` 的 `makeL3({ mapping: 'impulse' })` 係數相同）、`pathCppll3`（二分法調 `ω_c` 讓 DT 的 `|T|` −3 dB 等於設定值）、`PllDesignInput`（CPPLL 的兩個參數可省略）。`PllDesign` 多 `loop: SspllLoop | null`（`sspll.ts` 的 `makeLoop` 形式）、`inversionBands`（Hz；只在迴路穩定時算）、`fcHz`／`pmDeg`（`loopMargins`）、`cppll: Cppll3Design | null`；有反號帶時多一句資訊性註記「這個迴路有反號帶」（`/lab` 的 `isInformational` 認得，不列紅色警告）。手算用：`cppll3MinusReL(d, f)`（兩項與總和）、`cppll3InversionEdge(d)`（`−Re L = 1` 的根）。
- **9 權重的封閉式**（HC-LAB.1）：`pmuxClosedFormEigen(Ex, Ex2)`（`H_PD = 1`、8 相等機率、x 與相位獨立：`λ±`、7 個 `1/8`、`cond`、9×9 的 `R`）、`pmuxUniformStepLimits(Kq, λmax, λmin, μ)`。
- **`src/simulation/models/mimo.ts`（檔尾附加）**：`observableEigen(R, relTol = 1e-9) → { values, nullDim, lambdaMax, lambdaMin, cond, basis }`、`restrictTo(A, V)`（`VᵀAV`）、`delayedMimoMeanModel(J, M, d) → { A, poles, rho, stable }`（`δ_{k+1} = δ_k − MJδ_{k−d}` 的增廣狀態）、`delayedMimoCovariance(J, M, Rpsi, N, d, maxDim = 40)`（dlyap；不穩定或超過維度回 null）、`uniformStepMuMax(eig)`（`min 2Reλ/|λ|²`；有 `Reλ ≤ 0` 回 0）。
- **頁面層**：`paramMeta.ts` 的新控制項（校正架構、PMUX 相位序列在第 ① 組；regressor 正負號在第 ② 組；PHOS offset RMS 在第 ③ 組；CPPLL 的 PM／`r_p` 在第 ④ 組；`μ_p` 在第 ⑧ 組）；`ParamPanel` 的 `GROUP_NOTE`（`p.small.lab-group-note[data-group-note]`：第 ① 組在 pmux8 時說明架構、第 ② 組說明目前的正負號）；`logic.ts` 的 `pmuxMetricRows`、`mcMimoMetrics`；`tabs/plots.ts` 的 `figWeights9`、`figMcMimo`、`figSweepMimo`；`PipelineTab` 的 9 權重表（`[data-testid="pmux-weights"]`、`tr[data-weight]`、`tr[data-check="pmux-*"]`）；`diagrams.ts` 的 `CHART_PMUX9`（第 5 張，`LAB_CHARTS` 共 6 張）；公式 F-LAB.19–21（頁面的 TexBlock 直接取 `formulas.ts` 的 tex）；手算 HC-LAB.1、HC-LAB.2（`src/pages/lab/handcalcs.ts`、`handcalcs.test.tsx`）；`numbers.ts` 的 `pmuxNumbers()`、`cppll3Numbers()`。
- **Presets**：`src/data/presets/lab-user-sspll-pmux8.json`（4 GHz、CPPLL 320 MHz／PM 60°／`r_p = 2 + √3`＝案例頁 L3、8 相 MASH、PHOS RMS 173 fs、`a = 250` fs per Δ、`σ_v = 200` fs、N = 512、spec、不正規化；三個分頁共用參數，`presets.test.ts` 逐句核對預期文字）；既有的 9 個 Pipeline／FCW／MC／Compare preset 明寫 `"regressorSign": "legacy"`。Gallery 由 `ALL_PRESETS` 自動收錄，`levelsOf('unified-lab')` 的規則（quantize ⇒ L5，否則 L4）對新 preset 照樣成立，`src/pages/gallery/data.ts` 不需要改。

## 2026-10-19 新增：勘誤索引、延後載入的官方修正文字、嚴重度顏色（bundle，wave 5）

- **為什麼**：`ErratumLink`／`ChapterErratum` 原本直接 `import errata.json`（49 條的完整文字，74,667 B）。Rollup 把這個 module 放進**主 chunk**（`index-*.js`，每個路由第一次載入都要下載）——不是「每章各帶一份」（同一個 module 只會在一個 chunk 裡）；章節共用 chunk（`ChapterErratum-*.js`，約 120 KB）是章節共用元件的程式碼，不含勘誤文字。改成精簡索引後，errata.json 搬到自己的延後載入 chunk（`errata-*.js`，71,690 B、gzip 30,902 B），只有需要全文的頁面（驗證頁、Dashboard、Roadmap、Gallery、搜尋索引）與 `ChapterErratumNote` 才會載入。實測（同一棵工作樹，`npx vite build` 前後各一次）：**主 chunk 733,162 → 661,072 B（−72,090 B，−9.8%；gzip 238,647 → 207,867 B）**；所有 JS 總和 19,022,783 → 19,027,664 B（+4,881 B，224 → 227 個檔案：新增 `errata`、`ErratumLink` 兩個 chunk，共用 chunk 改名為 `chapter-*`），預算使用率仍是 98.1%。全文本來就只有一份，延後載入改善的是首次載入，不是總和。
- **`src/data/errataIndex.ts`**（產物，不要手改）：`ERRATA_INDEX: Record<string, { severity, area }>`、`erratumIndexEntry(id)`（編號不存在或是 `constructor` 之類的原型屬性名回 `undefined`）、型別 `ErratumSeverity`、`ErratumIndexEntry`；49 條共約 4.5 KB。由 `node scripts/build-errata-index.mjs`（`--check` 只比對不寫檔）從 `src/data/errata.json` 推導：**改了 errata.json 的 `eid`／`severity`／`area` 之後重跑一次**，否則 `src/data/errataIndex.test.ts` 失敗（該測試比對索引內容與 errata.json、跑 `--check` 確認檔案逐字一致）。同一個測試也禁止 `src/app`、`src/chapters`、`src/components`（`components/search/` 除外，搜尋索引本來就延後載入）靜態 import errata.json；要全文請動態 `import()`。
- **`ErratumLink`／`ChapterErratum`** 改讀索引（提示文字「E44（輕微）：§6–7 Polarity / Delay / Filtered-x」的內容不變）。**`ChapterErratumNote`** 的「官方修正文字」改成延後載入：`loadErratumCorrections()`（`components/chapter/ChapterErratum.tsx` 匯出；動態 `import('@/data/errata.json')`，所有區塊共用同一份 promise，失敗時清掉以便下次重試）。載入前外框 `aria-busy="true"`、徽章與本章的處理方式照常顯示，後面多一個 `span.c-erratum-block-loading`「載入修正文字…」；載入後換成 `details.c-erratum-block-details`；載入失敗顯示「修正文字載入失敗（請重新整理頁面）」；編號不在索引裡（打錯）時不載入、不畫。載入過一次之後才掛載的區塊第一次 render 就有 `details`（不閃「載入中」）。`resetErratumCorrections()` 只給測試用（讓載入前／失敗的畫面可以重現）。整章測試若要檢查官方修正文字，要 `await` 它出現（`findByText('官方修正文字')`）或先 `await loadErratumCorrections()`。
- **嚴重度顏色只有一套**（以前行內徽章的「輕微」是藍色、驗證頁的是灰色）：準則是 `pages/verification/common.tsx` 的 `SEVERITY_VARIANT`（high→`mismatch` 紅、medium→`erratum` 琥珀描邊、low→`neutral` 灰）。行內徽章（`ErratumLink`、`ChapterErratum`、驗證頁的 `ErratumChip`、Dashboard 的勘誤標記）是 `c-erratum-link` + `data-severity`，`links/erratumLink.css` 把 high／low 換成和 Badge 的 mismatch／neutral **完全相同**的字色、底色、框色；驗證頁勘誤卡片左邊的色條（`verification.css` 的 `.ver-erratum.sev-*`）等於該 variant 的字色。`src/components/links/erratumSeverity.test.ts` 解析 CSS 逐項比對（改任何一邊的顏色而沒改另一邊會失敗）。淺色與深色主題用同一組 CSS 變數，已在兩種主題實際渲染比對過三種嚴重度的字色、底色、框色。`/formulas` 的 `.fr-erratum.fr-sev-*` 與 Dashboard 的嚴重度長條（`SEV_COLOR`）是各自的寫法，沒有跟著改。
- **`texNum`**：頁面與章節的入口與「驗證頁整數原樣顯示」的例外寫在 `docs/dev-conventions.md` §2.2「數字進 TeX」；行為由 `src/pages/verification/texNum.test.ts` 固定。

## 2026-10-20 新增：Service worker——回訪加速與離線閱讀（offline，wave 6）

- **為什麼**：GitHub Pages 的 `Cache-Control: max-age=600`、只有 gzip；TTL 一過，回訪的每個檔案都要發一次條件請求，離線則完全打不開。現在只在 production build 註冊一個手寫的 service worker（不加套件）。
- **檔案**：`public/sw.js`（worker 本體，build 時原樣複製到 `dist/sw.js`）、`public/sw-routes.js`（路由判斷的純函式，`sw.js` 以 `importScripts` 載入，掛在 `self.LmsSwRoutes`）、`plugins/swManifest.ts`（資產清單的純函式）、`plugins/swPlugin.ts`（`vite.config.ts` 的 `swManifestPlugin()`：build 結束後把清單寫進 `dist/sw.js` 的 `var BUILD = null /*__SW_BUILD__*/`）、`src/app/swRegister.ts`（註冊、停用開關、定時檢查更新）、`src/app/swUpdate.tsx`＋`swUpdate.css`（更新提示）、`src/main.tsx` 末尾 5 行（`import.meta.env.PROD` 才動態載入 `swRegister`，dev server 與測試完全不碰）。
- **快取策略**（`routeFor` 決定；種類 `shell`／`immutable`／`font`／`swr`／不攔截）：
  - `shell`（index.html 與導覽請求）：network-first，用 `cache: 'no-cache'` 向伺服器驗證（略過 600 s 的 HTTP 快取）；離線、5xx、或 4 秒沒回應時用 install 時預快取的那份。**網路取得的 index.html 不寫進快取**：快取裡的 index.html 永遠和預快取的 JS／CSS 同一版，離線不會拼出新 HTML + 舊 chunk。
  - `immutable`（`assets/<名稱>-<8 碼 hash>.<副檔名>`：js、css、KaTeX／Inter 字型、圖）：cache-first，永久；只存 200 且 `type === 'basic'` 的回應（404 不存，`lazyRetry` 的重試與 reload 才拿得到新檔）。
  - `font`（沒有 hash 的字型）：cache-first；`swr`（其他 scope 內的 GET，例如 favicon）：stale-while-revalidate。
  - 不攔截：非 GET、`Range`、跨網域、scope 以外、`sw.js`／`sw-routes.js` 自己（由瀏覽器更新，註冊時 `updateViaCache: 'none'`）。
- **快取命名**（前綴 `lmspll-`，只動自己的，同 origin 其他專案的快取不碰）：`lmspll-shell-<version>`（一個版本一份，只放 index.html）、`lmspll-assets-v1`（有 hash 的檔案，跨版本共用）、`lmspll-swr-v1`。`version` = index.html 與全部輸出檔名（含 hash）的 SHA-256 前 10 碼；內容沒變就是同一版，不會跳更新提示。
- **install**：預快取 index.html（`cache: 'reload'`）與 index.html **直接**引用的檔案（entry JS、CSS、四個預載的 KaTeX 字型、favicon；8 個檔案、808,426 B 原始大小），再加上首頁 chunk 與它的靜態相依（見下方「修正回合補充」；合計 29 個檔案、1,663,105 B 原始大小，2026-10-20 建置實測）；lazy 的路由 chunk（約 320 個檔案、20 MB）不預載，第一次被用到時由 cache-first 路由存起來。任何一個檔案抓不到 ⇒ install 失敗、這一版不啟用（舊版照常服務）。**第一次載入**時 SW 還沒接管，首屏已經下載的 chunk 不會經過它：`swRegister` 在 `ready` 後送 `{ type: 'CACHE_URLS', urls }`（`performance` 的 resource 清單，只含 `/assets/`），SW 只接受「清單內、帶 hash、scope 內」的網址並從 HTTP 快取補進 assets 快取。
- **更新流程**：新版 `sw.js` 的位元組不同 ⇒ 瀏覽器下載並 install ⇒ **不自動 `skipWaiting`**，停在 `waiting` ⇒ `SwUpdatePrompt` 顯示「網站已更新：重新整理」＋「稍後」⇒ 按下去才對 waiting worker 送 `{ type: 'SKIP_WAITING' }`，`controllerchange` 之後 `location.reload()`（4 秒內沒等到也 reload；只有按按鈕的那個分頁 reload）。新版 `activate`：刪掉舊的 `lmspll-shell-*`；assets 快取裡**不在新清單**的舊 hash 刪除（清單內的保留）；`clients.claim()`。第一次安裝（頁面沒有 controller）不是更新，不顯示提示。長時間開著的分頁每小時與每次回到前景呼叫 `registration.update()`。注意 Rollup 的 chunk hash 會隨它 import 的 chunk 傳遞，主 chunk 一變，大半的 lazy chunk 檔名也跟著變，所以更新之後多數 chunk 要重新下載一次（和沒有 SW 時的部署一樣）。
- **與 `lazyRetry` 相容**：部署後舊 hash 404 ⇒ SW 不存 404 ⇒ `importWithRetry` 重試、再 reload ⇒ reload 是導覽請求，走 network-first，拿到新的 index.html 與新的 hash。快取裡有的舊 chunk 仍由舊 SW 提供，直到新版啟用並把它清掉。
- **怎麼停用**：(1) 使用者端：DevTools → Application → Service Workers → Unregister，並在 Cache Storage 刪掉 `lmspll-*`；或在 console 執行 `localStorage.setItem('lmspll.sw', 'off')` 後重新整理——`swRegister` 看到 `off` 就不註冊，並呼叫 `disableServiceWorker()`（unregister 全部並刪掉 `lmspll-` 快取）；恢復用 `localStorage.removeItem('lmspll.sw')`。(2) 站方緊急停用（這個自我解除版沒有在真實瀏覽器實測過）：把 `public/sw.js` 換成只含 `self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister().then(() => self.clients.matchAll()).then((cs) => cs.forEach((c) => c.navigate(c.url)))))` 的版本再部署（瀏覽器照常更新 sw.js，新版會把自己 unregister）；也可以刪掉 `src/main.tsx` 的註冊區塊，但已經安裝的 SW 不會因此消失，所以還是要先部署上面的自我解除版。
- **dev／測試**：dev server 與 vitest 不註冊（`import.meta.env.PROD`）；`public/sw.js` 在 dev 的 `BUILD` 是 `null`（沒取代），只做 runtime 快取。測試：`src/app/swRoutes.test.ts`（路由判斷）、`swManifest.test.ts`（清單與佔位字串取代）、`swWorker.test.ts`（用 `src/test/swHarness.ts` 在 vm 裡跑真的 `sw.js`：記憶體版 Cache API、可控 fetch，驗 install／activate／各路由／CACHE_URLS／離線）、`swRegister.test.ts`、`swUpdate.test.tsx`（jsdom，假的 registration／worker）。**真實瀏覽器**的行為（註冊、離線重新整理、更新提示）沒有自動測試，下面的實測用 puppeteer 手動做過。
- **實測**（2026-10-20，`npx vite build` → 模擬 GitHub Pages 的靜態伺服器：`/LMS_PLL_CAL/` 前綴、`max-age=600`、ETag／304；headless Chrome，每個情境一個全新的 browser context；章節頁 `#/ch/05`，伺服器端命中次數）：

| 情境 | 沒有 SW | 有 SW |
|---|---|---|
| 第一次載入（冷） | 48 個請求 | 51 個（多的是預快取與 `CACHE_URLS`，大多命中 HTTP 快取） |
| 回訪，TTL（600 s）內 | 0 | 3（index.html 的 304、`sw.js`、`sw-routes.js` 的更新檢查，都是 304） |
| 回訪，TTL 過期後（`max-age=0` 模擬） | 53（全部 304） | 2（index.html 的 304、favicon 的背景更新） |
| 離線重新整理章節頁／首頁（全新 profile，只在線上開過 `#/ch/05`） | 打不開（逾時） | 兩者都能開（首頁 chunk 與其靜態相依在 install 時預快取），章節頁的公式正常渲染（2,684 個 `.katex`） |
| 離線開沒造訪過的 `#/ch/09`、`#/ch/12`、`#/lab` | 打不開 | 也打不開：外框（標題、側欄）正常，內容區顯示 ErrorBoundary 的「重新載入頁面」，因為那幾個路由 chunk 從來沒下載過，沒有東西可以從快取拿 |

  更新：伺服器換成改過一個檔案的新版建置後 `registration.update()` ⇒ 出現「網站已更新」提示（舊版頁面在等待期間照常可用）⇒ 按「重新整理」⇒ 新 SW 接管、舊的 `lmspll-shell-*` 刪除、舊 hash 全部清掉（剩 0 個不在新清單的檔案）、離線仍可開。同一版本再檢查更新不會出現提示。`vite preview --base /LMS_PLL_CAL/` 下 scope 為 `/LMS_PLL_CAL/`、註冊後 `activated` 且接管頁面。主 chunk 只多了 `import.meta.env.PROD` 的 5 行；`swRegister-*.js` 是獨立的 lazy chunk（3,195 B、gzip 1,670 B）加 518 B 的 CSS，`sw.js` 18.6 KB（含 323 個檔名的清單）、`sw-routes.js` 4.0 KB。
- **已知限制**：離線保證「首頁」（預快取）與「看過的頁面」（連同它用到的共用 chunk 與字型）；沒看過的章節離線時顯示 ErrorBoundary。要整站離線得預載全部路由 chunk 與它們的相依 chunk（含 Mermaid、Plotly，合計約 20 MB），目前沒做（要做的話，建置時從 `bundle` 輸出的 `imports`／`dynamicImports` 展開依賴圖，並只在 Wi-Fi／非 `saveData` 時於閒置預載）。Safari 在 7 天沒互動後會清掉 SW 的快取（ITP）。`vite build` 之外的方式（直接複製 `public/`）部署時 `sw.js` 的 `BUILD` 是 `null`，只有 runtime 快取、沒有預快取。

## 2026-10-20 新增：深連結進 Beginner 收起的段落、跳轉去重、嚴重度顏色統一、逐步結論標籤、章節卡思考題進度（ux-links，wave 6）

- **問題**：`?f=F-14.24`、`?a=<id>` 的目標若在 `ModeGate` 裡，Beginner 的 DOM 只有一行佔位、沒有那個 id，跳轉靜靜失敗（ch05、ch07、ch14 都有）。
- **ModeGate 局部展開**（`src/app/settings.tsx` + `src/components/links/modeGate.ts`）：
  - Beginner 的佔位帶 `data-mode-gate`、`data-min`、`data-gate-ids`（這一段裡的 DOM id，空白分隔）。id 的來源：`ids` prop（選填，字串陣列，例如 `ids={['formula-F-14.24']}`）＋ `collectDomIds` 自動掃描 children 的 JSX（原生元素的 `id`、元件的 `id`；`F-` 開頭的元件 id，例如 `<TexBlock id="F-14.24">`，另外收 `formula-F-14.24`；巢狀 ModeGate 的 `ids`）。**掃描不到的**：id 在別的元件函式裡面才渲染（`<S5Mismatch />` 內部的公式）——要讓提示認得就手動給 `ids`，否則提示退回「展開這一頁收起的段落」。
  - `expandGates({ ids })`／`expandGates({ all: true })`：只在**目前這個路由路徑**、這一次瀏覽把含有這些 id 的段落（巢狀的一起）或這一頁所有收起的段落展開；`ModeGate` 用 `useSyncExternalStore` 訂閱。換了路徑就視為沒展開，**不寫 localStorage、不改全站模式**。`resetGateExpansion()` 清掉（測試用）。
  - Engineer 模式下 `min="research"` 的段落仍然不渲染、也沒有佔位（原有設計），所以不在這個機制內。
- **提示 `GateRevealHint`**（`src/components/links/GateRevealHint.tsx`，由 `AnchorDeepLink` 掛載，PageFrame 每頁都有）：目標在佔位的 `data-gate-ids` 裡 → **立刻**出現固定在畫面下方的提示「這一條在 Engineer 模式才展開」＋［展開這一段並跳過去］＋［改成 Engineer 模式（全站）］＋［關閉］（同時把那個佔位捲到畫面並標示）；`data-gate-ids` 沒有命中但等到逾時（6 s）頁面上仍有佔位 → 「這一頁有 Beginner 模式收起的段落」＋［展開這一頁收起的段落並跳過去］。按下展開 → `flushSync(expandGates)` → `revealAnchor`；目標晚一點才畫就 `waitAndReveal` 等 3 s，仍找不到顯示「展開之後還是找不到」。第二個按鈕是 `setMode(min)`（全站、寫入 localStorage）。沒有收起的段落時完全不介入（呼叫端照舊處理「找不到」）。
- **anchor.ts 新 API**：`waitAndReveal(domId, { timeoutMs, intervalMs, onReveal, onMiss })`——`onMiss(reason)`：`'gated'`（目標在收起的佔位裡，第一次輪詢就通知）或 `'timeout'`；回傳 `false` 表示沒人處理（gated 時繼續等到逾時）。`onRevealMiss(listener)`／`notifyRevealMiss(miss)`（listener 回傳 true = 接手）；`gatePlaceholderFor(domId)`、`allGatePlaceholders()`、`openAncestors`（原本就有，現在 `/formulas` 也用它）。`revealFromRoute` 已經把 `onMiss` 接到 `notifyRevealMiss`。
- **`pages/formulas/jump.ts` 去重**：展開祖先 `<details>`、輪詢、捲動、標示與位置校正全部改用 `anchor.ts`（`waitAndReveal`／`scrollToElement`）；`jump.ts` 只留「同一時間一個跳轉工作」與逾時的小提示（`showToast`，可一鍵切 Research 並重試）。逾時而且頁面有收起的段落時，改由 `GateRevealHint` 接手（不再顯示「找不到錨點」的小提示）。對外簽章不變（`jumpToFormula`、`waitForAnchor`、`anchorIdOf`、`openAncestors`、`showToast`、`removeToast`）；標示屬性從 `data-jump-target`＋inline outline 改成共用的 `data-link-target`（`links.css`）。
- **勘誤嚴重度顏色**：`/formulas` 的 `ErratumTag`、papers 的 `ErratumNote` 改成 `c-erratum-link` + `data-severity`（和 `ErratumLink` 同一套 CSS），`formulas.css` 的 `.fr-sev-*` 刪除；Dashboard 嚴重度長條的 `SEV_COLOR`（現在在 `dashboard/summaries.ts`）low 由 `--info` 改成 `--text-muted`，三個嚴重度的顏色 = 對應 Badge variant 的字色。**取代**上一節（2026-10-19「嚴重度顏色只有一套」）最後一句「`/formulas` 與 Dashboard 是各自的寫法」。`erratumSeverity.test.ts` 擴充涵蓋三處（色表、CSS 不再有自己的 `--b-*`、原始碼帶 `c-erratum-link` + `data-severity`），`erratumSeverityUses.test.tsx` 在 jsdom 驗證三種元件實際渲染出的 class 與 `data-severity`。
- **`HandCalcStep.claim`（選填）**：`'exact' | 'approx' | 'research'`，`HandCalc` 在該步的說明文字前顯示 `ClaimTag`（`.c-step-claim`）；沒給就不顯示。題目層級的 `claim` 維持「最弱的那一步」。已套用：`HC-LAB.1`（前 9 步＝特徵值與條件數 `exact`，`K_q`、`μ_max`、`τ_slow` 三步 `approx`）、`HC-05.9`（前 11 步＝η 到 √F `exact`，`K_eff` 與 `N(h)/N(0)` 兩步 `approx`）。要套用到別題：在步驟物件加 `claim: 'exact' | 'approx'`，並在步驟的 `why` 說明理由（`HandCalc.test.tsx` 的「逐步結論標籤」有範例）。
- **章節卡思考題進度**：Dashboard 章節卡（Engineer／Research）與章節表（Beginner）用 `ChapterQuiz`（`useQuizStats`，和骨幹卡同一份資料）顯示「思考題 2/5（答對 1）」，**只在有作答時**顯示（沒答過不佔位）。

### Service worker 修正回合補充（offline，wave 6）

- **首頁預快取**：首頁是 `lazyWithRetry(import('../pages/dashboard/index.tsx'))`，不在 index.html 的直接引用裡；從分享的章節連結進站的讀者離線時回不了首頁。`plugins/swManifest.ts` 的 `dashboardPrecache(chunks)` 在 `generateBundle` 取 `facadeModuleId` 以 `/src/pages/dashboard/index.tsx` 結尾的 chunk，連同遞移的靜態 `imports` 與 `viteMetadata.importedCss`（不展開 `dynamicImports`，Mermaid／Plotly 不進預快取），經 `buildSwManifest(..., extraPrecache)` 附加在 `precache` 後面（不在 bundle 的丟掉、已有的不重複）。預快取從 8 個檔案增加到 29 個。實測（全新 profile，只在線上開過 `#/ch/05`，關掉伺服器後重新整理 `#/`）：h1 正常、沒有 ErrorBoundary。
- **更新提示文案**：舊 SW 的 shell 是 network-first，部署後第一次導覽就已經拿到新 index.html，等待中的新 SW 只影響離線快取；文案因此改成「網站已更新：重新整理以啟用新版與其離線快取」。

### 深連結進收起段落：審查補充（ux-links，wave 6）

- `collectDomIds` 也認得章節的 `<Hand id="HC-14.10">`（另外收 `handcalc-HC-14.10`，即 HandCalc 的 `<section id>`）。實測 Beginner 模式下 ch05／ch07／ch14 所有被收起的公式與具名錨點（`formula-*`、`handcalc-*`）都在某個佔位的 `data-gate-ids` 裡，提示會立刻出現（不必等 6 s 逾時）。

## 2026-12-28 新增：Mermaid 圖型白名單、案例頁的延後資料、收緊的 bundle 預算（bundle，wave 6）

### Mermaid 圖型白名單

- **為什麼**：Mermaid 11 在 `mermaid.core.mjs` 以 `import("./chunks/mermaid.core/<模組>-<hash>.mjs")` 載入每一種圖型，Rollup 因此把 21 種全部打包，包括本站從來不畫的 gitGraph、architecture、mindmap（後兩者帶著 444 KB 的 cytoscape）。
- **白名單**：`src/components/mermaidDiagrams.ts` 的 `MERMAID_BUNDLED = ['flowchart', 'sequence', 'state', 'pie']`。同一個檔案的 `MERMAID_DIAGRAM_TYPES` 是「圖型 id ↔ 原始碼關鍵字 ↔ Mermaid 模組名稱」的對照表（對應 mermaid 11.4.1）。這個檔案沒有任何 import，`vite.config.ts`、`Mermaid` 元件與 `mermaidTestUtils.ts` 讀的是同一份。
- **build**：`plugins/mermaidWhitelist.ts` 的 `mermaidDiagramWhitelist()`（`apply: 'build'`）在 `resolveDynamicImport` 把白名單以外的模組換成虛擬 stub（chunk 檔名 `mermaid-unbundled-<模組>-<hash>.js`，18 個、每個約 220 B）；原模組沒有人 import，它獨占的依賴也就不會進 dist。只攔 `mermaid.core.mjs` 的**動態** import，共用的 `chunk-*.mjs` 與 dagre 不受影響。stub 一執行就丟出「這個圖型沒有打包進本站：<id>。要用它請把 '<id>' 加進 …」。build 結束時檢查白名單的每個模組都出現過；mermaid 升級後改名就讓 build 失敗，不會悄悄把所有圖換成 stub。
- **dev server 與測試**沒有經過 Rollup，所以 `renderMermaid`（`Mermaid.tsx`）與 `renderMermaidForTest` 在呼叫 Mermaid 之前先用 `unbundledMermaidDiagram(source)` 檢查，丟出同一句錯誤；圖的位置顯示既有的「Mermaid 圖解析失敗」。不認得的關鍵字（打錯字）不攔，照舊由 Mermaid 報語法錯誤。
- **新增圖型**：把 id 加進 `MERMAID_BUNDLED` → `npx vite build` → `node scripts/check-bundle-size.mjs dist`（必要時在 PR 說明並調整 BUDGETS、更新基準檔），並更新 `mermaidDiagrams.test.ts` 裡寫死的白名單。
- **pie 的代價**：目前站上沒有任何一張 pie（唯一的原始碼在 `diagramText.test.ts`，只測文字版的解析器），而它是白名單裡唯一需要 `@mermaid-js/parser` 的圖型：`pieDiagram-*.js` 352,225 B。它是延後載入的 chunk，讀者不會下載到；確定不用 pie 的話，從白名單拿掉可以讓總和再少約 0.35 MB。
- **驗證**：`mermaidDiagrams.test.ts`（對照表與安裝的 mermaid 一致、plugin 的判定、stub 內容、全站掃描只用白名單圖型）、`Mermaid.test.tsx`（元件的錯誤畫面）。沒有自動測試的是真的 build 結果：2026-12-28 以 `vite preview` 開 dist、在 headless Chrome 直接呼叫打包後的 Mermaid，flowchart／graph／sequenceDiagram／stateDiagram-v2／stateDiagram／pie 都畫得出 SVG，其餘 17 種都丟出上面那句錯誤。

### 案例頁 `/case/sspll` 的延後資料（`src/pages/case-sspll/lazyData.ts`、`CaseDataGate.tsx`）

- **哪些檔案**：`pred_vs_sim.json`（`'pred'`）、`ditherNumbers.json`（`'ditherNum'`）、`sim_dither_extract.json`（`'dither'`），各自一個 chunk（162,028／102,607／16,492 B）。`params`、`worked_examples`、`gos_dense_scan`、`docNumbers` 仍由 `data.ts` 同步 import。數字與原本完全相同，載入時照樣過 `loadWebJson` 的結構驗證。
- **`PRED`、`DITHER_NUM`、`DITHER`** 名稱不變，但現在是 `deferredCaseData(kind)` 的替身（Proxy）：資料到齊後和原物件一樣用；還沒載入就讀欄位會丟出說明該怎麼做的錯誤。所以**不可以在模組頂層讀它們的欄位**（`CodeSourceLab.tsx` 的 `CODE_TAU` 因此寫成常數 0.05，由 `caseDataGate.test.tsx` 核對等於 golden 的 `tau_dead`；`TWO_STAGE_DZ` 改成函式 `twoStageDeadZoneScore()`）。
- **`<CaseDataGate needs={['pred']} anchors={[{ id: 'cs-7', title: '…', level?: 2 | 3 }]}>`**：資料到齊前在原位放同 id、同標題的佔位（`section.cs-deferred[data-deferred][aria-busy]`），目錄、深連結與 JumpTo 都找得到；到齊後換成 children。捲到佔位之後佔位被換掉，會對新的同 id 元素再捲一次（使用者自己捲動過、或超過 6 s 就不搶）。只有一小格要用資料時改用 `useCaseData(['pred'], watchId)` 自己處理 `status`（§0 的結論表）。
- **什麼時候載入**：佔位離視窗不到 900 px；網址帶 `?a=`／`?f=`（一次載入全部三個，因為目標可能在任何一節）；`beforeprint`；點了指向還沒渲染的錨點的 JumpTo。沒有 `IntersectionObserver` 的環境（jsdom）立刻載入。
- **測試**：會渲染這一頁或讀這三個物件的測試先 `beforeAll(() => loadAllCaseData(), 60_000)`。
- **實測**（2026-12-28，`vite preview`、1280×900、headless Chrome）：第一次載入不捲動時三個檔案都沒有下載；從目錄跳到 §10b、§16、§7 與 7 個深連結（含 `?a=cs-15-4`、`?f=F-CS.21`）的目標都停在視窗頂端下 68–69 px（和改之前的 build 相同），Beginner 模式的目錄跳轉也一樣。
- **首屏之後的補載**：進頁面 2.5 s 之後、主執行緒閒置時把還沒載入的節也載進來（`afterFirstScreen`），所以瀏覽器的頁內搜尋（Ctrl+F）找得到後面各節的文字。**已知限制**：在那之前，或讀者開了「節省數據」時，還沒捲到的節只有標題，Ctrl+F 找不到；網路慢時太早按列印，預覽可能還是佔位，再開一次即可。

### bundle 大小（main 32ef38a → wave 6 工作樹，同一台機器各建置一次）

| 項目 | 之前 | 之後 | 新預算 |
|---|---:|---:|---:|
| 所有 JS 總和 | 19,059,077 B（227 個檔案） | 17,895,945 B（218 個檔案） | 18,800,000 B |
| `page-case-sspll`（最大的非 plotly chunk） | 1,073,081 B（gzip 348,692 B） | 798,135 B（gzip 272,542 B） | 880,000 B |
| Plotly | 1,385,481 B | 1,385,481 B | 1,530,000 B（沒有動） |

Mermaid 的部分約 −1.20 MB。總和的預算小於「白名單失效」時的大小（約 19.1 MB），plugin 若悄悄不作用，`check-bundle-size` 會失敗。

## 2026-12-29 整合補記（wave 6）

- 前面 `diagramText.test.ts` 說明裡的 fixture 張數已過時：現在是 ch05（28 張）與 ch11b（7 張，拆圖後多了 `CHART_INL_LMS`）。
- `scripts/diagram-audit.mjs`、`scroll-audit.mjs`、`screenshots.mjs` 會自己對頁面派送 `beforeprint`／`afterprint` 並等 `[data-deferred]` 消失，案例頁的路由直接用 `/case/sspll` 即可量到全部的圖（不必再加 `?a=symbols`）。
- `erratumSummary`（`pages/formulas/errata.ts`）與 Dashboard 勘誤清單的 `title` 先過 `accessibleText`：`errata.json` 的 `$…$` 不會以 LaTeX 原始碼露在提示文字裡。
