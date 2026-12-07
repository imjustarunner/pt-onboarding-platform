/** Screening source rows support My Work and remain outside general task lists. */
export const generalTaskSql = (alias='t') => `COALESCE(${alias ? alias+'.' : ''}source_ref_type,'') <> 'school_intake_review'`;
