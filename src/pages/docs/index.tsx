import type { GetServerSideProps } from "next";

export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: {
    destination: "/docs/api",
    permanent: false,
  },
});

export default function DocsIndexRedirect() {
  return null;
}
