import clinical from './vitest.clinical-workflow-followup.config.js';
export default {...clinical,test:{...clinical.test,include:[...clinical.test.include,
 'src/views/admin/__tests__/ClientManagementView.setup.test.js','src/components/admin/__tests__/ClientNameDuplicatesPanel.workspace.test.js','src/components/clientExchange/__tests__/ClientExchangePanel.test.js',
 'src/views/admin/__tests__/OfficeClients.workspace.test.js','src/views/admin/__tests__/OfficeClientsAssignments.test.js',
 'src/components/messages/__tests__/MessagesHubShell.threading.test.js','src/components/messages/__tests__/MessagesHubShell.secureClientLink.test.js',
 'src/components/guardian/__tests__/FamilyPortalNavigation.test.js','src/components/guardian/__tests__/FamilyNotificationTextConsent.test.js',
 'src/components/schedule/__tests__/AppointmentVirtualRoom.test.js','src/utils/__tests__/notificationActions.test.js','src/components/admin/__tests__/GuardianNotificationPreferences.test.js']}};
