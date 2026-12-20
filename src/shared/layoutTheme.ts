// Injected as a style element so the pinned map stylesheet stays byte-identical.
import tokens from './tokens.css?inline'
import floorScene from './floorScene.css?inline'
import chrome from './layoutChrome.css?inline'

const style = document.createElement('style')
style.textContent = tokens + chrome + floorScene
document.head.append(style)
