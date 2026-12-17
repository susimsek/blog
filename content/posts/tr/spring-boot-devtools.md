---
title: 'Spring Boot DevTools'
publishedDate: '2026-05-29'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-05-29'
summary: 'Spring Boot DevTools ile canlı yeniden yükleme, önbellek ayarları, yeniden başlatma istisnaları ve hata ayıklamayı yapılandırın.'
thumbnail: '/images/spring-boot-devtools-thumbnail.webp'
readingTime: '2 dk okuma'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'devtools'
    name: 'Geliştirme Araçları'
    color: 'orange'
---

Spring Boot DevTools, geliştirme sürecinizi hızlandırmak isteyen geliştiriciler için olmazsa olmaz bir aracıdır. Bu kılavuz, canlı yeniden yükleme, önbellekleme ve hata ayıklama iyileştirmeleri dahil olmak üzere DevTools'ın özelliklerini ve kurulumunu anlatmaktadır.

---

## 🌟 Neden Spring Boot DevTools Kullanılmalı?

Spring Boot DevTools geliştiricilere şunları sunar:

- Otomatik Yeniden Başlatma: Derlenmiş classpath dosyaları değiştiğinde uygulamayı yeniden başlatır.
- Önbellekleme İyileştirmeleri: Daha hızlı yineleme için şablon önbelleklemesini devre dışı bırakır.
- Hata Ayıklama Araçları: Geliştirme sürecinde hata ayıklama deneyimini iyileştirir.

---

## 📋 Gereksinimler

📋 Şunlara sahip olduğunuzdan emin olun:

- ☕ Java Geliştirme Kiti (JDK) 17+
- 📦 Maven veya Gradle yüklenmiş
- 🔤 Bir Java IDE (IntelliJ IDEA, Eclipse gibi)

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

DevTools'u etkinleştirmek için projenize aşağıdaki bağımlılıkları ekleyin:

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-devtools</artifactId>
  <scope>runtime</scope>
</dependency>
```

- Gradle:

```groovy filename="build.gradle"
runtimeOnly 'org.springframework.boot:spring-boot-devtools'
```

---

## 🛠️ Adım 2: DevTools'u Yapılandırın

Spring Boot DevTools, minimal yapılandırma gerektirir ancak bazı özelleştirme seçenekleri sunar. İşte bazı yaygın yapılandırma örnekleri:

### Canlı Yeniden Yükleme

LiveReload sunucusu varsayılan olarak etkindir; tarayıcının yenilenmesi için bir LiveReload tarayıcı eklentisi gerekir. DevTools'un uygulamayı yeniden başlatması için kod değişiklikleri derlenerek classpath güncellenmelidir.

### Önbellekleme

Şablonlar için önbellekleme devre dışı bırakılır:

```properties filename="application.properties"
spring.thymeleaf.cache=false
spring.freemarker.cache=false
```

### Yeniden Başlatma Hariç Tutmaları

Belirli dosyaları veya dizinleri yeniden başlatmadan hariç tutun:

```properties filename="application.properties"
spring.devtools.restart.exclude=static/**,public/**
```

---

## 🛠️ Adım 3: Hata Ayıklama İyileştirmeleri

Yerel çalışan uygulamada kesme noktaları kullanmak için IDE'nizin hata ayıklayıcısını kullanın.

:::warning
DevTools uzaktan desteği ayrı bir özelliktir, uzaktan hata ayıklayıcı değildir ve üretimde kesinlikle etkinleştirilmemelidir. İstemci ve güvenlik gereksinimleri için [Spring Boot DevTools belgelerine](https://docs.spring.io/spring-boot/reference/using/devtools.html#using.devtools.remote) bakın.
:::

---

## ▶️ Uygulamayı Çalıştırma

Uygulamayı aşağıdaki komutla çalıştırın:

```bash
./mvnw spring-boot:run
```

Bir sınıfı değiştirip IDE'nizde projeyi yeniden derleyin; uygulama bağlamının yeniden başlatıldığını gözlemleyin. Statik dosyalar ve şablonlar uygulamayı yeniden başlatmadan tarayıcıyı yenileyebilir.

---

## 🧪 DevTools'u Test Etme

Spring Boot DevTools özelliklerini aşağıdaki şekilde test edebilirsiniz:

- Otomatik Yeniden Başlatma: Controller'da bir değişiklik yapıp projeyi yeniden derleyin. Uygulama yeniden başlatılmalıdır.
- Şablon Güncellemeleri: Bir `.html` dosyasını güncelleyerek sunucuyu yeniden başlatmadan değişiklikleri kontrol edin.
- Hata Ayıklama: Uygulamayı IDE'nizin hata ayıklama modunda çalıştırıp yerel bir kesme noktasını doğrulayın.

---

## 🏁 Sonuç

Artık Spring Boot DevTools için üretim odaklı bir Spring Boot temeliniz var. Sonraki adımda ayarları kendi domainine uyarlayıp test ve gözlemlenebilirlik katmanını ekleyerek gerçek trafik altında doğrulayın.
