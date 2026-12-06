import {expect,it} from 'vitest';
import {contrastRatio,contrastTextColor,readableBrandText} from '../colorContrast.js';
import {useDigitalFormTheme} from '../../components/digital-form/useDigitalFormTheme.js';
it.each(['#6dccc0','#1e4d3b','#777777','#ffffff','#000000','#abc','#00aacc'])('keeps button text readable against %s',color=>{
 expect(contrastRatio(color,contrastTextColor(color))).toBeGreaterThanOrEqual(4.5);
});
it('retains the mint brand while using readable button text and headings',()=>{
 const {shellVars}=useDigitalFormTheme({colorPalette:{primary:'#6dccc0'}});
 expect(shellVars.value['--df-primary']).toBe('#6dccc0');
 expect(shellVars.value['--df-on-primary']).toBe('#111827');
 expect(contrastRatio(shellVars.value['--df-heading'],'#ffffff')).toBeGreaterThanOrEqual(4.5);
 expect(readableBrandText('#1e4d3b')).toBe('#1e4d3b');
});
