// Saved text colors, as they appear on the light plan (floorScene.css draws them the same way).
// WHITE is the default ink: it draws dark on light plans and white on the dark export.
export const planTextInk = { WHITE: '#0f2a33', GREEN: '#0b7f45', RED: '#c62020', YELLOW: '#a86f00' } as const
export const inkLabel = (color: string) => (color === 'WHITE' ? 'BLACK' : color)
// Drawn thickness of an exterior wall line, in feet. Measurements always run to its center.
export const WALL_STROKE_WIDTH = 0.5
