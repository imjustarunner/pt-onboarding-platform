export const secureReferralPages={itsco:{path:'/itscoreferrals',fax:'719-431-8895',name:'ITSCO'},nlu:{path:'/nlureferrals',fax:'919-750-0350',name:'Next Level Up'},tisi:{path:'/innerstrengthreferrals',fax:'719-302-2551',name:'Inner Strength'}};
export const secureReferralUrl=slug=>secureReferralPages[slug]?`https://auricwell.com${secureReferralPages[slug].path}`:null;
export const isSecureReferralPath=path=>/^\/(?:itscoreferrals|nlureferrals|innerstrengthreferrals|tisireferrals|referrals)(?:\/|$)/.test(path)||/\/admin\/secure-referrals(?:\/|$)/.test(path);
