/**
 * Last line of every shader that draws straight onto the canvas (not into a
 * render target). The canvas is premultiplied (the native format of every
 * browser compositor; premultipliedAlpha: false can make Safari convert each
 * frame before showing it). Three's normal blending already multiplies rgb by
 * alpha once; this second multiply keeps the printed colours exactly as they
 * looked on the old non-premultiplied canvas (Dec 2026, Safari stutter).
 */
export const CANVAS_OUT = 'gl_FragColor.rgb *= gl_FragColor.a;';
