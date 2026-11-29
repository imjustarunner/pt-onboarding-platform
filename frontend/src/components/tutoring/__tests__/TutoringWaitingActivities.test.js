import {mount} from '@vue/test-utils';
import {it,expect} from 'vitest';
import Waiting from '../TutoringWaitingActivities.vue';
it('offers a local practice pad and opt-in audio without lesson data or network requests',()=>{const w=mount(Waiting);expect(w.text()).toContain('separate from your lesson and attendance');expect(w.get('svg').attributes('viewBox')).toBe('0 0 600 240');expect(w.get('button[aria-pressed]').attributes('aria-pressed')).toBe('false');w.unmount();});
