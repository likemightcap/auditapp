import type { Project } from '../types'

export function canModel(project: Project) {
  return project.floors.some(
    (floor) =>
      floor.wallSegments.length >= 3 ||
      floor.entities.some((entity) => entity.type === 'rectangle' && entity.width && entity.height),
  )
}
