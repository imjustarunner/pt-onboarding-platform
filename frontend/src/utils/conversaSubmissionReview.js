import { beginConversaSubmission } from './conversaSubmissionIntent.js';

// Reopening a recovered draft is a read-only operation until the sender chooses an action.
function reviewDialog(status, multiple) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    const heading = document.createElement('h2');
    heading.textContent = 'Review previous submission';
    dialog.setAttribute('aria-label',heading.textContent);
    const description = document.createElement('p');
    const definitive = status.state === 'not_submitted';
    const history = status.historyState || 'unconfirmed';
    description.textContent = status.state === 'unavailable'
      ? 'No receipt is available to this account. Check the conversation and scheduled messages.'
      : `Submission: ${status.state}. Current communication history: ${history}. Check the original before closing this draft.`;
    const label = document.createElement('label');
    const check = document.createElement('input'); check.type = 'checkbox';
    label.append(check, document.createTextNode(' I have checked the original in communication history or with Support.'));
    const buttons = document.createElement('p');
    const button = (label, value) => {
      const element = document.createElement('button'); element.type = 'button'; element.textContent = label;
      element.addEventListener('click',()=>dialog.close(value)); buttons.append(element); return element;
    };
    button('Keep draft','keep');
    // A closed review never executes the previous operation. The caller may then clear its draft.
    const finish = button(multiple ? 'Keep reviewed recipient and continue' : 'Close reviewed draft without sending','close');
    finish.disabled = true;
    let retry = null;
    if (status.state === 'unavailable' || definitive) {
      retry = button(definitive ? 'Start a new send' : 'Submit with the original reference','submit');
      retry.disabled = true;
    }
    check.addEventListener('change',()=>{finish.disabled = !check.checked; if(retry)retry.disabled=!check.checked;});
    dialog.append(heading,description,label,buttons); document.body.append(dialog);
    dialog.addEventListener('close',()=>{const choice=dialog.returnValue;dialog.remove();resolve(choice);},{once:true});
    dialog.showModal();
  });
}

export async function prepareConversaSubmission(request, api, { multiple = false, review = reviewDialog } = {}) {
  let submission = await beginConversaSubmission(request);
  if (!submission) throw new Error('Sign in again before sending this draft.');
  if (!submission.recovered) return submission;
  const {data} = await api.post('/messages/submission-status',{conversaIntentId:submission.payload.conversaIntentId},{skipGlobalLoading:true});
  const choice = await review(data,multiple);
  if (choice === 'close') return {...submission, closeWithoutSending:true};
  if (choice === 'submit' && data.state === 'not_submitted') {
    submission.complete();
    return beginConversaSubmission(request);
  }
  if (choice === 'submit' && data.state === 'unavailable') return submission;
  throw new Error('Draft retained for review. No new submission was made.');
}
