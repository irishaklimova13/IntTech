import { createStore } from 'vuex';
import game, { type RootState } from './game';

export default createStore<RootState>({ modules: { game } });
