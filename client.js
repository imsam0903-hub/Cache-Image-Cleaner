'use strict';
const readRequests = new Set(['STATUS','SITE','DETAIL']);
function requestOnce(message) {
  return new Promise((resolve,reject) => {
    let done=false;
    const finish=(error,result)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(result);};
    const timer=setTimeout(()=>finish(new Error('TIMEOUT')),readRequests.has(message.type)?1600:30000);
    try { chrome.runtime.sendMessage(message, response=>{
      const err=chrome.runtime.lastError;
      if(err) {console.debug?.('[Cache Cleaner]',message.type,err.message);finish(new Error('MESSAGE_FAILED'));}
      else if(!response || response.failed) finish(new Error(response?.code || 'NO_RESPONSE'));
      else finish(null,response);
    }); } catch(e) {console.debug?.('[Cache Cleaner]',message.type,e);finish(new Error('MESSAGE_FAILED'));}
  });
}
async function send(message) {
  const delays = readRequests.has(message.type) ? [250, 500] : [];
  for (let i = 0; ; i++) {
    try {return await requestOnce(message);}
    catch(e) {
      if (i >= delays.length) {
        console.debug?.('[Cache Cleaner]',message.type,e.message);
        throw e;
      }
      await new Promise(resolve=>setTimeout(resolve,delays[i]));
    }
  }
}
function connectionNotice(error){return tr('connectionError')+' ['+(error?.message || 'UNKNOWN')+']';}
