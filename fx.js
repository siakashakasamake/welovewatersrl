// =====================================================================
// EFFETTI GSAP + ScrollTrigger (sopra Lenis e alle animazioni di main.js)
// Si attivano solo se GSAP è caricato e se l'utente non ha ridotto le animazioni.
// =====================================================================
(function(){
  var RM=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(RM||!window.gsap||!window.ScrollTrigger)return;
  var FINE=matchMedia('(hover:hover) and (pointer:fine)').matches;
  gsap.registerPlugin(ScrollTrigger);
  document.documentElement.classList.add('fx');
  var lenis=window.wlwLenis||null;
  if(lenis)lenis.on('scroll',ScrollTrigger.update);
  var fold=innerHeight*.92;
  function below(el){return el.getBoundingClientRect().top>fold}

  // 1) hero: allo scroll il testo sale e sfuma, la foto si avvicina
  var hero=document.querySelector('.hero');
  if(hero){
    var st={trigger:hero,start:'top top',end:'bottom top',scrub:true};
    var hm=hero.querySelector('.hero-main');
    if(hm)gsap.to(hm,{yPercent:-18,opacity:.15,ease:'none',scrollTrigger:st});
    gsap.fromTo(hero,{'--hs':1},{'--hs':1.12,ease:'none',scrollTrigger:st});
  }

  // 2) titoli: parola per parola, dalla sfocatura al nitido
  function splitWords(el){
    var words=[];
    (function walk(n){
      [].slice.call(n.childNodes).forEach(function(c){
        if(c.nodeType===3){
          var parts=c.textContent.split(/(\s+)/),f=document.createDocumentFragment();
          parts.forEach(function(p){
            if(!p)return;
            if(/^\s+$/.test(p)){f.appendChild(document.createTextNode(p));return}
            var s=document.createElement('span');s.className='w';s.textContent=p;f.appendChild(s);words.push(s);
          });
          n.replaceChild(f,c);
        }else if(c.nodeType===1&&c.tagName!=='BR'&&c.tagName!=='svg'){walk(c)}
      });
    })(el);
    return words;
  }
  document.querySelectorAll('main h2').forEach(function(h){
    if(!below(h)||h.closest('.hero,.ph,form'))return;
    h.classList.remove('rv');h.style.transitionDelay='';
    var w=splitWords(h);if(!w.length)return;
    gsap.from(w,{opacity:0,yPercent:40,filter:'blur(10px)',duration:.9,ease:'power3.out',stagger:.045,
      scrollTrigger:{trigger:h,start:'top 88%',once:true},
      onComplete:function(){gsap.set(w,{clearProps:'filter,transform'})}});
  });

  // 3) etichette: le lettere si "decifrano" quando entrano in vista
  var CH='ABCDEFGHILMNOPQRSTUVZ0123456789';
  document.querySelectorAll('main .eyebrow').forEach(function(e){
    if(!below(e)||e.children.length)return;
    var txt=e.textContent;if(!txt.trim())return;
    e.setAttribute('aria-label',txt);
    ScrollTrigger.create({trigger:e,start:'top 90%',once:true,onEnter:function(){
      var o={p:0};
      gsap.to(o,{p:1,duration:1.1,ease:'power2.out',onUpdate:function(){
        var k=Math.floor(o.p*txt.length),s='';
        for(var i=0;i<txt.length;i++){var c=txt[i];s+=(i<k||c===' ')?c:CH[(Math.random()*CH.length)|0]}
        e.textContent=s;
      },onComplete:function(){e.textContent=txt}});
    }});
  });

  // 4) nastro scorrevole: accelera e inverte la direzione con la velocità dello scroll
  var mq=document.querySelector('.mq-track');
  if(mq&&mq.getAnimations){
    var an=mq.getAnimations()[0],rate=1,lastY=scrollY,vel=0;
    var skew=gsap.quickTo(mq.querySelectorAll('span'),'skewX',{duration:.4,ease:'power3'});
    gsap.ticker.add(function(){
      var v=lenis?lenis.velocity:(scrollY-lastY);lastY=scrollY;
      vel+=(v-vel)*.2;
      var target=gsap.utils.clamp(-8,10,1+vel*.35);
      rate+=(target-rate)*.08;
      if(an)an.playbackRate=Math.abs(rate)<.05?.05:rate;
      skew(gsap.utils.clamp(-12,12,-vel*.6));
    });
  }

  // 5) "Come lavoriamo": una linea d'acqua collega i passaggi mentre scorri
  var steps=document.querySelector('.steps');
  if(steps){
    gsap.matchMedia().add('(min-width:761px)',function(){
      var line=document.createElement('i');line.className='steps-line';line.setAttribute('aria-hidden','true');
      steps.appendChild(line);
      var lis=steps.querySelectorAll('li'),n=lis.length;
      gsap.fromTo(line,{scaleX:0},{scaleX:1,ease:'none',scrollTrigger:{trigger:steps,start:'top 75%',end:'bottom 45%',scrub:.6,
        onUpdate:function(self){var k=self.progress*n;lis.forEach(function(li,i){li.classList.toggle('lit',k>i+.05)})}}});
      return function(){line.remove();lis.forEach(function(li){li.classList.remove('lit')})};
    });
  }

  // 6) schede inclinabili in 3D seguendo il cursore (via variabili CSS, per non toccare gli ingressi)
  if(FINE){
    document.querySelectorAll('.bento .tile,.tiles .tile,.cp,.why-i').forEach(function(t){
      var max=t.classList.contains('tile')?7:5;
      var rx=gsap.quickTo(t,'--rx',{duration:.5,ease:'power3'}),ry=gsap.quickTo(t,'--ry',{duration:.5,ease:'power3'});
      t.addEventListener('mousemove',function(e){
        if(t.classList.contains('rv')&&!t.classList.contains('in'))return;
        if(!t.classList.contains('tilt')){t.classList.add('tilt');var g=document.createElement('span');g.className='glare';g.setAttribute('aria-hidden','true');t.appendChild(g)}
        var r=t.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
        ry((x-.5)*max*2);rx(-(y-.5)*max*2);
        t.style.setProperty('--mx',(x*100).toFixed(1)+'%');t.style.setProperty('--my',(y*100).toFixed(1)+'%');
      });
      t.addEventListener('mouseleave',function(){rx(0);ry(0)});
    });
  }

  // 7) contatori: un piccolo rimbalzo quando arrivano al numero
  document.querySelectorAll('.count').forEach(function(c){
    if(!below(c))return;
    gsap.set(c,{display:'inline-block'});
    gsap.from(c,{scale:.6,transformOrigin:'50% 80%',duration:1.2,ease:'elastic.out(1,.5)',scrollTrigger:{trigger:c,start:'top 85%',once:true}});
  });

  addEventListener('load',function(){ScrollTrigger.refresh()});
})();
