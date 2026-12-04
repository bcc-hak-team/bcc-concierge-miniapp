import mockGeoBridge from './mockAdapter';
import type { IGeoBridge } from '../types';

// Пока платформа не отдала мост — мок (см. types.ts, ).
const geoBridge: IGeoBridge = mockGeoBridge;

export default geoBridge;
