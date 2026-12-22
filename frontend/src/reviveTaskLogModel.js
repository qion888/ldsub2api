// Compatibility entry; login and revive now share one observer.
import {observeLoginTask} from './loginTaskObserver.js';
export const observeReviveTask = (request, options) => observeLoginTask(request, 'revive', options);
