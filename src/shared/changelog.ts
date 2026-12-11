export interface Release {
  date: string;
  version: string;
  changes: string[];
}

export const nextBuildChanges: string[] = [
  "Bảng Tính năng mới chỉ hiện năm thay đổi chính của bản mới nhất; các bản cũ gập lại, bấm để mở.",
  "Menu mô hình ảnh chia hai nhóm Tiêu chuẩn và Tiết kiệm, mỗi nhóm có một mô hình Đề xuất, và có thêm FLUX 3.1 Fast, Muse Image, MAI-Image 2.7 giá rẻ hơn.",
  "Nano Banana Pro và Nano Banana 2.1 được thay bằng Nano Banana 3; ảnh đã tạo vẫn giữ tên mô hình cũ.",
  "Giá video nhân vật nói của Gemini Omni Flash 1.2 nay tính đúng giá thật, cao hơn trước; cảnh không lời của Veo 3.1 Lite rẻ hơn.",
  "Menu mô hình video cũng chia hai nhóm Tiêu chuẩn và Tiết kiệm, mỗi nhóm có một mô hình Đề xuất.",
  "Có thêm HeyGen Video, mô hình video giá rẻ, được đề xuất trong nhóm Tiết kiệm.",
  "Khi có ngân sách, Tự động chọn Veo 3.1 Lite hoặc HeyGen Video thay cho MiniMax H3 Max Turbo, vì hai mô hình này nói tiếng Việt chuẩn hơn.",
  "Ảnh tham chiếu trong Dàn dựng hiện to hơn, dễ xem hơn.",
  "Bấm Dừng thì video dừng hẳn: không còn ảnh hay cảnh nào được gửi đi sau đó.",
  "Mất mạng trong lúc gửi tiếng động không còn làm video thiếu tiếng động.",
  "Khi Claude bên ngoài làm tiếp trong một loạt đã xong hoặc đã lưu trữ, loạt đó tự mở lại.",
  "Tắt Dùng lại tư liệu thì giá của video đã dàn dựng được tính lại ngay.",
  "Lỗi khi tải kịch bản, ghim, lưu trữ, đổi tên hay Đưa về ngân sách nay hiện ra thay vì im lặng.",
  "Số Đã chi nay theo đúng hóa đơn thật với mọi mô hình.",
  "Khi tài khoản tạo video bị từ chối, ứng dụng báo rõ điều đó và không thử lại vô ích.",
  "Giá mỗi ảnh cảnh nay tính theo số ảnh tham chiếu; rê chuột vào giá để xem cách tính.",
];

const RELEASES: Release[] = [
  {
    date: "2026-12-10",
    version: "0.6.0",
    changes: [
      "Đặt ngân sách cho mỗi video trong cài đặt series: ứng dụng chọn mô hình vừa tiền, và video không tự chi quá mức đó.",
      "Mỗi video có ba ô Kịch bản, Dàn dựng, Video ngay trên đầu để chuyển giữa các phần của nó; nút ← đưa về danh sách.",
      "Kịch bản và Dàn dựng hiện cùng một danh sách, cùng thứ tự; video đã tạo vẫn nằm đúng chỗ của nó.",
      "Series có thể để AI tự thêm bối cảnh hợp với từng kịch bản khi dàn dựng.",
      'Khi dịch vụ làm hỏng một ảnh hay cảnh, video tự gửi làm lại thay vì chờ mãi, và báo "Dịch vụ đang bận" thay vì "Mất kết nối".',
      "Ô nhập yêu cầu video của series nằm ngay dưới tên series và luôn hiện khi cuộn trang.",
      "Các nút cho cả loạt chỉ hiện ở danh sách; khi mở một video chỉ còn nút của video đó.",
      "Công tắc, ô tích và thanh tiến độ dùng màu trung tính; màu xanh chỉ còn ở nút chính.",
      "Bước Tải xuống hiện các video thành một danh sách như Kịch bản và Dàn dựng: bấm một dòng để xem, tích ô để chọn tải.",
      "Khi mở khung chat, thanh các bước và các nút vẫn nằm trên một dòng.",
      "Nhãn trạng thái trên một kịch bản mở đúng dàn dựng hoặc đúng video của nó; ở Tải xuống có nút về video đang xem; phím Esc đưa kịch bản đang mở về danh sách.",
      "Từ một video có nút sang thẳng dàn dựng của nó, và từ dàn dựng có nút về đúng video đó.",
      "Bấm một kịch bản để mở riêng, rồi dùng phím ← → để sang kịch bản hoặc video trước, sau; các bản của một kịch bản chọn ở ô 2/4.",
      "Khi một câu thoại bị từ chối, video báo đúng câu đó, không gửi lại lời cũ và gợi ý lời khác để tạo tiếp.",
      'Trong bảng chi phí, "Ảnh trượt" nay gọi là "Ảnh tĩnh".',
      "Đặt ngân sách ngay khi tạo series mới ở trang chủ.",
      "Mô hình chỉ chọn ở ô Mô hình; khi có ngân sách, mô hình làm video vượt ngân sách bị làm mờ.",
      "Ô Mô hình hiện giá riêng của từng mô hình, theo giây hoặc theo ảnh, thay cho giá cả video.",
      "Cài đặt Video tách riêng ngân sách, độ dài và mô hình; dòng Giá mỗi video cho biết giá và cách đưa về ngân sách.",
      "Thêm độ dài video 20 giây.",
      "Trang series gọn hơn: video gần đây ở trên cùng, cài đặt, ghi nhớ và tư liệu chia thành ba thẻ.",
      "Ngân sách gọn trong một ô trên thanh công cụ; bấm vào để xem và xử lý các video vượt.",
      "Kịch bản đang rút gọn ghi rõ trong danh sách, giữ nguyên chỗ và số, và hoàn tác được.",
      "Dàn dựng cho thấy giá và độ dài của từng video, và chỉ nhắc khi video cần bạn xem lại; mở một video để xem từng cảnh là nói, ảnh tĩnh hay chuyển động.",
      "Mỗi cảnh trong Dàn dựng hiện ảnh to của chính nó, ghi rõ đâu là lời thoại, mô tả cảnh và ảnh; danh sách khung hình riêng đã bỏ.",
      "Số của kịch bản không còn đổi khi nhân bản, xóa hay ghim; bản nhân bản giữ luôn dàn dựng.",
      "Chọn thể loại ngay đầu khung tạo series; trang series ghi rõ thể loại.",
      "Ảnh nhân vật, sản phẩm và bối cảnh của series to hơn, nhân vật hiện rõ mặt.",
      "Ô nhập yêu cầu ở trang series nổi bật hơn; danh sách gần đây gọn hơn.",
    ],
  },
  {
    date: "2026-12-09",
    version: "0.5.0",
    changes: [
      "Chọn sản phẩm cho kịch bản mới ngay ở ô nhập yêu cầu. Kịch bản mới luôn có sản phẩm của series, trừ khi bạn chọn không có sản phẩm.",
      "Khung chat không còn quay mãi ở một bước bị ngắt khi app tắt giữa chừng.",
      "Các bản của cùng một kịch bản gộp thành một chồng thẻ, bản bạn chọn nằm trên cùng và chỉ bản đó được đưa đi làm video.",
      'Thanh bên liệt kê các phiên làm việc, phiên vừa làm nằm trên cùng, bấm "Xong" để cất phiên đã làm xong.',
      "Trang chủ mới: chọn thể loại video rồi mô tả series ngay tại đó. Kịch bản và cách dựng cảnh đi theo thể loại đã chọn.",
      "Có sẵn ba nhân vật mẫu, kèm ảnh và giọng, để bắt đầu series ngay mà không phải tạo nhân vật.",
      "Thêm hai thể loại: Kể chuyện có giọng đọc và Video không lộ mặt.",
      "Chọn thể loại sẽ điền sẵn một mô tả mẫu để bạn sửa lại.",
      "Có sẵn bốn bối cảnh mẫu để dùng ngay cho series mới.",
      "Trang chủ có lựa chọn Tự do khi bạn không theo thể loại nào.",
      "Đổi bối cảnh của series không còn làm đổi cảnh của video đang tạo.",
      "Video tạo riêng chỉ dừng để nghe và xem cảnh chính khi series chưa có video nào đã tải về.",
      "Ở bước Kịch bản, giữ một nút để tạo hết video: ứng dụng tự dàn dựng rồi tạo video.",
      "Thiết lập của series hiện ngay trên trang series: đổi độ dài, thêm sản phẩm hay sửa định hướng là lưu luôn.",
      "Mất mạng hoặc tắt app giữa chừng không còn làm một bước bị tính tiền hai lần.",
      "Thêm mô hình video Happy Wan và Happy Wan Prime, mô hình ảnh Nano Banana 3; FLUX 3 được thay bằng FLUX 3.1.",
      "Video mới dùng Happy Wan khi để mô hình Tự động, thay cho Wan 3.0.",
    ],
  },
  {
    date: "2026-12-08",
    version: "0.4.0",
    changes: [
      "Sửa lời vài câu trên video đã xong mà không phải tạo lại cả video: chỉ cảnh có lời đổi được làm lại.",
      "Độ dài video chọn được từ 15 giây tới 3 phút 30 giây.",
      "Câu thoại của nhân vật không có mặt trong cảnh giờ được lồng tiếng, nhanh hơn và rẻ hơn.",
      "Có thể làm lại riêng giọng của một cảnh.",
      "Gemini và Eleven được đề xuất khi chọn giọng cho nhân vật.",
      "Thêm Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite và Gemini Omni Flash 1.2 cho cảnh nhân vật nói.",
      "Số phiên bản của ứng dụng hiện ở thanh trên cùng.",
      "Kết nối Claude trên máy tính trong Cài đặt để Claude làm từ nhân vật, series, kịch bản tới video; Claude báo giá trước mỗi việc tốn tiền và chi trong giới hạn mỗi ngày bạn đặt.",
      "Cảnh động dùng lại giờ luôn vừa với độ dài của cảnh.",
      "Thống kê cho biết số tiền tiết kiệm được nhờ dùng lại tư liệu.",
    ],
  },
  {
    date: "2026-12-07",
    version: "0.3.0",
    changes: [
      "Khung chat và màn hình “Mức sử dụng” cho biết bạn đang dùng tài khoản Claude nào.",
      "Phiên làm việc có dữ liệu bị thiếu vẫn mở và chat được, không còn báo lỗi.",
      "Trên màn hình nhỏ, nút “Tạo video” luôn hiện, không còn bị khuất.",
      "Sản phẩm được vẽ ngay trong cảnh, đúng kích thước thật, có thể đặt trên bàn, cầm trên tay hoặc dùng theo kịch bản; không còn nút “Tách nền”.",
      "Xuất được toàn bộ dữ liệu, gồm cả ảnh và video, trong Cài đặt.",
    ],
  },
  {
    date: "2026-12-04",
    version: "0.2.0",
    changes: [
      "Một phiên làm việc giờ làm nhiều video cùng lúc, tuy nhiên vẫn ưu tiên video đầu tiên xong trước.",
      "Máy Mac không tự ngủ khi đang làm video, bạn cứ để máy chạy hết cả phiên làm việc.",
      "Bước 4 mới “Tải xuống”: xem video đã xong, tích chọn và lưu về máy.",
      "Chọn mô hình AI cho cả series, từng video hoặc từng cảnh.",
      "Video làm xong rồi vẫn làm lại được từng câu thoại.",
      "“Nhân bản” để sao chép kịch bản, “Tạo bản khác” để làm thêm một phiên bản của video.",
      "Bật hoặc tắt “Phụ đề” cho video đã xong.",
      "Nhân vật: chọn mô hình giọng đọc, sửa câu nghe thử và lưu nhiều phiên bản giọng.",
      "Bối cảnh: dùng AI tạo ảnh từ mô tả hoặc ảnh mẫu.",
      "Video làm xong tốn ít dung lượng hơn. Chọn “Lưu trữ” cho cả phiên làm việc để máy trống thêm.",
    ],
  },
];

export const releasesNewestFirst: Release[] = [...RELEASES].sort((a, b) =>
  b.date.localeCompare(a.date),
);

export const newestReleaseDate: string | undefined = releasesNewestFirst[0]?.date;
