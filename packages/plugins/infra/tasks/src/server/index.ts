// What a plugin leaves work with, and offers to do it through.

export { enqueue, Tasks } from './service.ts'
export {
  PRIORITY,
  TaskFailed,
  TaskPostponed,
  type NewTask,
  type Priority,
  type Task,
  type TaskHandler,
  type TaskStanding,
} from './task.ts'
