import {formatClientInitials} from '../clientInitials.js';
import { expect,it } from 'vitest';
import { generatedClientInitials } from '../clientInitials';
it.each([['Ekko Loisel','Ekk Loi'],['  EKKO    LOISEL ','Ekk Loi'],['Alex Middle Example','Ale Exa'],['Ana Li','Ana Li'],['','']])('generates spaced, title-case initials for %s',(input,expected)=>expect(generatedClientInitials(input)).toBe(expected));

it('formats stored uppercase three-letter name codes without changing other identifiers',()=>{
 expect(formatClientInitials('MICBRI')).toBe('MicBri');expect(formatClientInitials('GERRIVGAR')).toBe('GerRivGar');
 expect(formatClientInitials('MicBri')).toBe('MicBri');expect(formatClientInitials('123456')).toBe('123456');expect(formatClientInitials('MB')).toBe('MB');
});
