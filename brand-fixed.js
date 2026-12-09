(function(){
  var mq={matches:true};
  function setup(){
    try{
      if(document.querySelector('.brand-block'))return;
      var a=document.querySelector('.top > a, header a.brand, header .brand, .brand-lockup > a.brand, .editorial-brand, header a[aria-label*="home" i]');
      if(!a){a=document.createElement('a');a.className='brand lfx-autohome';a.href='/index.html';a.setAttribute('aria-label','LADFOX home');a.innerHTML='<img src="/Images/Logo-no-background-480.webp" alt="LADFOX" width="480" height="320">';document.body.insertBefore(a,document.body.firstChild);}
      var host=a.closest('header,.top')||(a.classList.contains('lfx-autohome')?null:a.parentElement);
      if(a.classList.contains('editorial-brand')||!a.querySelector('img')){
        a.innerHTML='<img src="/Images/Logo-no-background-480.webp" alt="LADFOX" width="480" height="320">';
      }
      var tag=document.querySelector('.lfx-tag');
      var tagHome=tag?{p:tag.parentNode,n:tag.nextSibling}:null;
      if(!tag){tag=document.createElement('p');tag.textContent='Family Hatton Garden jeweller';}
      var aHome={p:a.parentNode,n:a.nextSibling};
      function apply(){
        if(mq.matches){
          a.classList.add('lfx-pin');tag.classList.add('lfx-pin-tag');if(host)host.classList.add('lfx-pin-host');
          document.body.insertBefore(tag,document.body.firstChild);
          document.body.insertBefore(a,document.body.firstChild);
        }else{
          a.classList.remove('lfx-pin');tag.classList.remove('lfx-pin-tag');if(host)host.classList.remove('lfx-pin-host');
          aHome.p.insertBefore(a,aHome.n&&aHome.n.parentNode===aHome.p?aHome.n:null);
          if(tagHome)tagHome.p.insertBefore(tag,tagHome.n&&tagHome.n.parentNode===tagHome.p?tagHome.n:null);else if(tag.parentNode)tag.parentNode.removeChild(tag);
        }
      }

      var rv=document.querySelector('.brand-review-link');
      if(!rv){
        rv=document.createElement('a');rv.className='brand-review-link';rv.target='_blank';rv.rel='noopener';rv.setAttribute('aria-label','Read LADFOX Google reviews');
        rv.href='https://www.google.com/search?q=ladfox+london&oq=ladfox+londo&sourceid=chrome&ie=UTF-8#lrd=0x48761b9ead271775:0xc2d0822fe5763a31,1,,,,';
        rv.innerHTML='<img class="brand-review-badge" src="/assets/images/google-reviews-yellow-240.webp" alt="LADFOX Google reviews badge" width="240" height="160">';
      }
      /*lfx-dupbadge*/document.querySelectorAll('.brand-review-badge').forEach(function(i){if(!rv.contains(i)){var h=i.closest('a')||i;if(h!==rv&&h.parentNode)h.parentNode.removeChild(h);}});rv.classList.add('lfx-pin-review');document.body.insertBefore(rv,document.body.firstChild);
      apply();
      
    }catch(e){}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup);else setup();
})();
/*lfx-heading-release*/
(function(){
  var mq=window.matchMedia('(max-width:720px)');
  function init(){
    var h=document.querySelector('.home-process .hp-pin .home-section-heading');
    var pin=document.querySelector('.home-process .hp-pin');
    var st=document.querySelector('.home-process .hp-step');
    if(!h||!pin||!st)return;
    function upd(){
      if(!mq.matches){h.style.transform='';return;}
      var topv=parseFloat(getComputedStyle(st).top)||0;
      var limit=topv+st.offsetHeight;          // pin bottom when the last step is released
      var off=pin.getBoundingClientRect().bottom-limit;
      h.style.transform=off<0?'translateY('+off+'px)':'';
    }
    window.addEventListener('scroll',upd,{passive:true});window.addEventListener('resize',upd);upd();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
/*lfx-testimonial-height*/
(function(){
  function init(){
    var sl=document.querySelector('[data-testimonials-slider]');
    var tr=sl&&sl.querySelector('.testimonials-track');
    if(!sl||!tr)return;
    var items=[].slice.call(tr.querySelectorAll('.testimonial'));
    if(!items.length)return;
    sl.style.transition='height .35s ease';
    function idx(){var m=/translateX\(-?([\d.]+)%\)/.exec(tr.style.transform||'');return m?Math.round(parseFloat(m[1])/100):0;}
    function fit(){var a=items[Math.min(idx(),items.length-1)];if(a)sl.style.height=a.offsetHeight+'px';}
    new MutationObserver(fit).observe(tr,{attributes:true,attributeFilter:['style']});
    window.addEventListener('resize',fit);window.addEventListener('load',fit);
    [].forEach.call(sl.querySelectorAll('img'),function(i){i.addEventListener('load',fit)});
    fit();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
/*lfx-reveal-all*/
(function(){
  if(document.body.hasAttribute('data-reveal-none')||!('IntersectionObserver' in window))return;
  if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  function stuck(e){var p=e;while(p&&p!==document.body){var pos=getComputedStyle(p).position;if(pos==='fixed'||pos==='sticky')return true;p=p.parentElement}return false}
  function init(){
    var sel='main p, main h1, main h2, main h3, main h4, main li, main figure, main img, main details, main .btn, main a.btn, main button, main label, main blockquote, main table, main .art-fig, footer p, footer a, footer h2, footer h3, .lfx-former';
    var vh=window.innerHeight;
    var skip='header,.topbar,#quickMessagePanel,.home-process,.lfx-qm,.wk-hero,.lfx-moved-actions,.scroll-blackout,.testimonials,.quick-message-bubble,.xs-btns,.xmas-strip,.hp-steps,[data-ring-rotator],.lfx-pin,.lfx-pin-tag,.lfx-pin-review,nav,.menu-toggle,.cookie,[id*=cookie],[class*=cookie]';
    var all=Array.prototype.slice.call(document.querySelectorAll(sel));
    var t=all.filter(function(e){
      if(e.closest(skip))return false;
      if(e.querySelector&&e.querySelector('main p, main li, main h2, main h3, main figure, main details, main img, main .btn')&&!e.matches('figure,details'))return false;
      if(e.tagName==='IMG'&&e.closest('figure,.btn,a,button,label'))return false;
      if(e.matches('li')&&e.closest('details'))return false;
      var r=e.getBoundingClientRect();
      if(r.height===0||r.top<vh*0.85)return false;
      if(stuck(e))return false;
      return true;
    });
    // nested duplicates: drop descendants of other targets
    var set=new Set(t);
    t=t.filter(function(e){var p=e.parentElement;while(p){if(set.has(p))return false;p=p.parentElement}return true});
    if(!t.length)return;
    var io=new IntersectionObserver(function(es){es.forEach(function(en){en.target.classList.toggle('is-visible',en.isIntersecting)})},{threshold:0,rootMargin:'0px 0px -6% 0px'});
    t.forEach(function(e){e.classList.add('scroll-blackout','lfx-ra');io.observe(e)});
  }
  if(document.readyState==='complete')setTimeout(init,60);else window.addEventListener('load',function(){setTimeout(init,60)});
})();
/*lfx-cta-reveal*/
(function(){
  if(!('IntersectionObserver' in window))return;
  function init(){
    var box=document.querySelector('.lfx-moved-actions');if(!box)return;
    box.classList.remove('scroll-blackout','is-visible');
    var els=[document.getElementById('ringBrowseLink'),document.getElementById('ringDesignerLink')].filter(Boolean);
    var io=new IntersectionObserver(function(es){es.forEach(function(en){en.target.classList.toggle('is-visible',en.isIntersecting)})},{threshold:.5});
    els.forEach(function(e){e.classList.add('scroll-blackout');io.observe(e)});
  }
  if(document.readyState==='complete')init();else window.addEventListener('load',init);
})();
/*lfx-cta-video*/
(function(){
  function init(){
    var a=document.getElementById('ringBrowseLink');
    if(!a||a.querySelector('video'))return;
    var v=document.createElement('video');
    v.src='/Images/oval-hidden-halo.mp4';v.muted=true;v.loop=true;v.autoplay=true;v.playsInline=true;v.preload='metadata';
    v.setAttribute('muted','');v.setAttribute('playsinline','');v.setAttribute('aria-hidden','true');v.className='lfx-cta-video';
    a.insertBefore(v,a.firstChild);
    var p=v.play();if(p&&p.catch)p.catch(function(){});
  }
  if(document.readyState==='complete')init();else window.addEventListener('load',init);
})();
/*lfx-steps-auto*/
(function(){
  function init(){
    var wrap=document.querySelector('.home-process .hp-steps');if(!wrap)return;
    var steps=[].slice.call(wrap.querySelectorAll('.hp-step'));if(steps.length<2)return;
    var i=0,timer=null;
    function show(k){steps.forEach(function(s,j){s.classList.toggle('lfx-on',j===k)})}
    function start(){if(timer)return;timer=setInterval(function(){i=(i+1)%steps.length;show(i)},3200)}
    function stop(){clearInterval(timer);timer=null}
    var cta=wrap.querySelector('.hp-step-cta');if(cta){cta.classList.add('lfx-cta-fixed');wrap.parentNode.insertBefore(cta,wrap.nextSibling)}
    show(0);
    if('IntersectionObserver' in window){
      new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){start()}else{stop();i=0;show(0)}})},{threshold:.3}).observe(wrap);
    }else start();
  }
  if(document.readyState==='complete')init();else window.addEventListener('load',init);
})();
/*lfx-cta-active*/
(function(){
  if(!('IntersectionObserver' in window))return;
  function init(){
    var els=[document.getElementById('ringBrowseLink'),document.getElementById('ringDesignerLink')].filter(Boolean);
    if(!els.length)return;
    var io=new IntersectionObserver(function(es){es.forEach(function(en){en.target.classList.toggle('lfx-active',en.isIntersecting)})},{rootMargin:'-46% 0px -46% 0px',threshold:0});
    els.forEach(function(e){io.observe(e)});
  }
  if(document.readyState==='complete')init();else window.addEventListener('load',init);
})();
/*lfx-process-heading-free*/
(function(){
  function init(){
    var h=document.getElementById('processShowHeading');if(!h)return;
    function strip(){['font-size','font-weight','line-height','letter-spacing','font-family'].forEach(function(p){if(h.style.getPropertyValue(p))h.style.removeProperty(p)})}
    strip();
    new MutationObserver(strip).observe(h,{attributes:true,attributeFilter:['style']});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
/*lfx-gallery-dim*/
(function(){
  function init(){
    var items=document.querySelectorAll('.g-grid .g-item');if(!items.length||!('IntersectionObserver' in window))return;
    var io=new IntersectionObserver(function(es){es.forEach(function(e){e.target.classList.toggle('lfx-g-on',e.isIntersecting)})},{rootMargin:'-30% 0px -30% 0px',threshold:0});
    items.forEach(function(i){io.observe(i)});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
