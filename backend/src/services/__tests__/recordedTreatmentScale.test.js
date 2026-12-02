import {it,expect} from 'vitest';
import {withRecordedObjectiveScale} from '../treatmentPlanImport.service.js';
it('recovers explicitly recorded anchors without mutating the approved treatment plan',()=>{
 const original={objective_text:'Progress will be measured on a 1-10 scale from a current level of 3 to a target of 8.',scale_start:null,scale_target:null};
 expect(withRecordedObjectiveScale(original)).toMatchObject({scale_start:3,scale_target:8,scale_direction:'increase'});expect(original.scale_start).toBeNull();
});
it('keeps stored anchors and alternate measures authoritative',()=>{
 const objective={objective_text:'Current level of 3 to a target of 8 on a 1-10 scale.',scale_start:4,scale_target:7,scale_direction:'increase'};
 expect(withRecordedObjectiveScale(objective)).toMatchObject({scale_start:4,scale_target:7});
 const alternate={...objective,measurement_method:'Alternate measure: days attended'};expect(withRecordedObjectiveScale(alternate)).toBe(alternate);
 expect(withRecordedObjectiveScale({objective_text:'Practice skills twice weekly.'})).toMatchObject({scale_start:null,scale_target:null});
});
