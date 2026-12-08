// Injected as a style element so the pinned map stylesheet stays byte-identical.
import tokens from './tokens.css?inline'
import chrome from './layoutChrome.css?inline'

const style = document.createElement('style')
style.textContent = tokens + chrome
document.head.append(style)
