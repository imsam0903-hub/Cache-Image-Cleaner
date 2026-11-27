'use strict';
const readRequests = new Set(['STATUS','SITE','DETAIL']);
function requestOnce(message) {
  return new Promise((resolve,reject) => {
    let done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(result);};
    const timer=setTimeout(()=>finish(new Error('TIMEOUT')),readRequests.has(message.type)?4000:30000);
    try { chrome.runtime.sendMessage(message, response=>{
      const err=chrome.runtime.lastError;
      if(err) {console.warn('[Cache Cleaner]',message.type,err.message);finish(new Error('MESSAGE_FAILED'));}
      else if(!response || response.failed) finish(new Error(response?.code || 'NO_RESPONSE'));
      else finish(null,response);
    }); } catch(e) {console.warn('[Cache Cleaner]',message.type,e);finish(new Error('MESSAGE_FAILED'));}
  });
}
async function send(message) {
  try {return await requestOnce(message);}
  catch(e) {
    console.warn('[Cache Cleaner]',message.type,e.message);
    if(!readRequests.has(message.type)) throw e;
    await new Promise(resolve=>setTimeout(resolve,250));
    try {return await requestOnce(message);} catch(err){console.error('[Cache Cleaner]',message.type,err.message);throw err;}
  }
}
function connectionNotice(error){return tr('connectionError')+' ['+(error?.message || 'UNKNOWN')+']';}
