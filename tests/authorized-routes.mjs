import {publicRoute} from '../server/public-routes.mjs';
export const authorizedRoutes=()=>['iceland','brussels','paris','faroe'].map(publicRoute);
